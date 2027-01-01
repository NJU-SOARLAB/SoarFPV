// Only the static website imports this module, and only on an explicit
// multiplayer action. IDs at the signaling service never include an alias.
import { Peer, type DataConnection } from 'peerjs'
import type { Dial, Link } from './client'
import { ALPHABET, parseCommand } from './commands'
import { CODE_LENGTH, MAX_PLAYERS } from './protocol'
import { peerReceiver } from './peer-messages'
import type { HostReply, HostRequest } from './room-worker'

const protocol = 'soarfpv-v2'
const unavailable = '房间信令服务暂不可用，请稍后再试'
const failed = '无法建立直连，请检查网络并重试'
const invalid = '联机协议不匹配'
const limit = 128 * 1024

function roomCode() {
  return Array.from(crypto.getRandomValues(new Uint8Array(CODE_LENGTH)), (n) => ALPHABET[n % ALPHABET.length]).join(
    '',
  )
}

export const openDirect: Dial = (initial, receive, fail) => {
  let closed = false,
    opened = false
  let peer: Peer | undefined, worker: Worker | undefined, host: DataConnection | undefined
  let serial = 1
  const clients = new Map<string, { channel: DataConnection; confirm: () => void }>()
  const timers = new Set<ReturnType<typeof setTimeout>>()
  const later = (fn: () => void, ms: number) => {
    const token = setTimeout(() => {
      timers.delete(token)
      if (!closed) fn()
    }, ms)
    timers.add(token)
    return () => {
      clearTimeout(token)
      timers.delete(token)
    }
  }
  const post = (message: HostRequest) => worker?.postMessage(message)
  const transmit = (channel: DataConnection, line: string) => {
    if (!channel.open) return
    if (channel.dataChannel.bufferedAmount > limit) return channel.close()
    try {
      channel.dataChannel.send(line)
    } catch {
      channel.close()
    }
  }
  const link: Link = {
    get readyState() {
      return closed ? 3 : opened ? 1 : 0
    },
    get bufferedAmount() {
      return host?.dataChannel?.bufferedAmount ?? 0
    },
    send(data) {
      if (closed || !opened) return
      if (host) transmit(host, data)
      else {
        const packet = parseCommand(JSON.parse(data))
        if (typeof packet === 'string') return fail(packet)
        post({ type: 'command', id: '1', packet })
      }
    },
    close() {
      if (closed) return
      closed = true
      for (const timer of timers) clearTimeout(timer)
      timers.clear()
      worker?.terminate()
      worker = undefined
      clients.clear()
      peer?.destroy()
    },
  }

  function accept(channel: DataConnection) {
    if (
      !worker ||
      !opened ||
      channel.label !== protocol ||
      channel.serialization !== 'raw' ||
      clients.size >= MAX_PLAYERS
    ) {
      channel.close()
      return
    }
    const id = String(++serial)
    const stop = later(() => drop(), 15000)
    clients.set(id, { channel, confirm: stop })
    const drop = () => {
      if (!clients.delete(id)) return
      stop()
      post({ type: 'drop', id })
      channel.close()
    }
    let tokens = 120,
      last = performance.now()
    channel.on('close', drop)
    channel.on('error', drop)
    channel.on('data', (data) => {
      if (!clients.has(id)) return
      if (typeof data !== 'string' || data.length > 1024) return drop()
      const now = performance.now()
      tokens = Math.min(120, tokens + (now - last) * 0.12)
      last = now
      let packet: ReturnType<typeof parseCommand>
      try {
        packet = parseCommand(JSON.parse(data))
      } catch {
        return drop()
      }
      if (typeof packet === 'string') return drop()
      tokens -= packet.type === 'input' ? 1 : 12
      if (tokens < 0) return drop()
      post({ type: 'command', id, packet })
    })
  }
  function connect() {
    if (typeof RTCPeerConnection === 'undefined') return fail('当前浏览器不支持 WebRTC 联机')
    const request = parseCommand(JSON.parse(JSON.stringify(initial)))
    if (typeof request === 'string') return fail(request)
    if (request.type !== 'create' && request.type !== 'join') return fail(invalid)
    const hosting = request.type === 'create'
    const code = hosting ? roomCode() : request.code
    const target = protocol + '-' + code
    const instance = (peer = new Peer(hosting ? target : protocol + '-guest-' + crypto.randomUUID(), {
      secure: true,
      debug: 0,
    }))
    instance.on('connection', accept)
    instance.on('call', (call) => call.close())
    instance.on('close', () => {
      if (!closed) fail(unavailable)
    })
    instance.on('error', (error) => {
      if (closed) return
      if (!opened) {
        fail(
          error.type === 'peer-unavailable'
            ? '房间不存在或已关闭'
            : error.type === 'unavailable-id'
              ? '房间码冲突，请重新建房'
              : unavailable,
        )
      }
    })
    // Established data channels can keep flying during a signal outage.
    instance.on('disconnected', () => {
      if (closed || !hosting) return
      later(() => {
        if (!instance.destroyed && instance.disconnected) instance.reconnect()
      }, 1500)
    })
    instance.once('open', () => {
      if (closed) return
      if (request.type === 'create') {
        try {
          worker = new Worker(new URL('./room-worker.ts', import.meta.url), { type: 'module', name: 'SoarFPV room' })
          worker.onerror = () => fail('场地载入失败，请重试')
          worker.onmessage = ({ data }: MessageEvent<HostReply>) => {
            if (closed) return
            if (data.type === 'fatal') return fail(data.reason)
            if (data.id === '1') {
              opened = true
              receive(data.data)
            } else {
              const member = clients.get(data.id)
              if (member) {
                if (data.welcome) member.confirm()
                transmit(member.channel, data.data)
              }
            }
          }
          post({ type: 'open', root: new URL('.', location.href).href, code, options: request })
        } catch {
          fail('场地载入失败，请重试')
        }
      } else {
        const valid = peerReceiver(code)
        const channel = (host = instance.connect(target, { reliable: true, serialization: 'raw', label: protocol }))
        channel.on('open', () => {
          if (!closed) transmit(channel, JSON.stringify(request))
        })
        channel.on('data', (data) => {
          if (closed) return
          if (!valid(data)) return fail(invalid)
          opened = true
          receive(data)
        })
        channel.on('error', () => {
          if (!closed) fail(failed)
        })
        channel.on('close', () => {
          if (!closed) fail(opened ? '房主已离开或连接中断' : failed)
        })
      }
    })
  }
  // Install the caller's cancellation handle before delivering any failures.
  queueMicrotask(() => {
    if (closed) return
    try {
      connect()
    } catch {
      fail(failed)
    }
  })
  return link
}
