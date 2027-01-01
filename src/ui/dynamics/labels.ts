import type { Frame } from '../../sim/fleet'
import type { BenchSetup, BenchTest, Signal, Sweep } from '../../sim/bench-solver'
import { derivativeSpecs, type Perturbation } from '../../sim/bench-solver'
import { isEnglish } from '../i18n'

export const l = (zh: string, en: string) => (isEnglish() ? en : zh)

export function pages(f: Frame): BenchTest[] {
  return f.kind === 'heli' ? ['power', 'aero', 'pitch', 'rates'] : ['power', 'aero', 'rates']
}
export const tabName = (key: BenchTest) =>
  ({
    power: l('动力测试', 'Power'),
    aero: l('气动分析', 'Aerodynamics'),
    pitch: l('总距曲线', 'Collective'),
    rates: l('操控响应', 'Controls'),
  })[key]

export function channel(signal: Signal): [string, string, number] {
  switch (signal) {
    case 'thrust':
      return [l('推力', 'Thrust'), 'N', 2]
    case 'power':
      return [l('功率', 'Power'), 'W', 0]
    case 'ratio':
      return [l('推重比', 'Thrust / weight'), '×', 2]
    case 'current':
      return [l('电池电流', 'Pack current'), 'A', 1]
    case 'fuelFlow':
      return [l('瞬时油耗', 'Fuel flow'), 'mL/min', 1]
    case 'angle':
      return [l('总距角', 'Collective'), '°', 2]
    case 'rpm':
      return [l('主旋翼', 'Head speed'), 'rpm', 0]
    case 'lift':
      return [l('升力', 'Lift'), 'N', 2]
    case 'drag':
      return [l('阻力', 'Drag'), 'N', 2]
    case 'cl':
      return [l('升力系数', 'Lift coeff.'), 'Cₗ', 3]
    case 'cd':
      return [l('阻力系数', 'Drag coeff.'), 'Cᴅ', 3]
    case 'loss':
      return [l('克服阻力功率', 'Drag power'), 'W', 1]
    case 'pressure':
      return [l('动压', 'Dynamic pressure'), 'Pa', 1]
    case 'rate':
      return [l('实际角速度', 'Body rate'), '°/s', 1]
    case 'target':
      return [l('目标角速度', 'Target rate'), '°/s', 1]
    case 'travel':
      return [l('舵面指令', 'Surface input'), '%', 0]
    case 'speed':
      return [l('空速', 'Airspeed'), 'm/s', 1]
    case 'height':
      return [l('高度变化', 'Height change'), 'm', 2]
    case 'deltaLift':
      return [l('升力变化', 'Δ Lift'), 'N', 3]
    case 'deltaSide':
      return [l('侧力变化', 'Δ Side'), 'N', 3]
    case 'deltaPitch':
      return [l('俯仰力矩变化', 'Δ Pitch moment'), 'N·m', 3]
    case 'deltaRoll':
      return [l('滚转力矩变化', 'Δ Roll moment'), 'N·m', 3]
    case 'deltaYaw':
      return [l('偏航力矩变化', 'Δ Yaw moment'), 'N·m', 3]
    case 'localSlope':
      return [l('局部导数', 'Local slope'), '', 4]
    case 'angularAccel':
      return [l('角加速度变化', 'Δ Angular accel.'), '°/s²', 1]
    case 'linearAccel':
      return [l('加速度变化', 'Δ Accel.'), 'm/s²', 3]
    case 'sink':
      return [l('下沉率', 'Sink rate'), 'm/s', 3]
    case 'glideRatio':
      return [l('滑翔比', 'Glide ratio'), 'L/D', 2]
    case 'trimAlpha':
      return [l('配平迎角', 'Trim α'), '°', 2]
    case 'trimElevator':
      return [l('升降舵配平', 'Elevator'), '%', 2]
  }
}
export const stickName = (f: Frame) =>
  f.kind === 'heli' ? l('总距杆', 'Collective stick') : l('油门杆', 'Throttle')
export function plotUnit(s: Sweep, k: number) {
  if (s.channels[k] !== 'localSlope') return channel(s.channels[k])[1]
  return s.variable === 'alpha' || s.variable === 'beta' ? 'rad⁻¹' : s.variable === 'surface' ? '/δ' : ''
}
export const axisName = (b: BenchSetup) =>
  ({ roll: l('横滚', 'Roll'), pitch: l('俯仰', 'Pitch'), yaw: l('偏航', 'Yaw') })[b.axis]
export const perturbation = (x: Perturbation) =>
  ({
    q: l('俯仰角速度 q', 'Pitch rate q'),
    p: l('滚转角速度 p', 'Roll rate p'),
    r: l('偏航角速度 r', 'Yaw rate r'),
    alpha: l('迎角 α', 'Angle of attack α'),
    beta: l('侧滑角 β', 'Sideslip β'),
    alphaDot: l('迎角变化率 α̇', 'AoA rate α̇'),
    betaDot: l('侧滑变化率 β̇', 'Slip rate β̇'),
    elevator: l('升降舵 δe', 'Elevator δe'),
    aileron: l('副翼 δa', 'Aileron δa'),
    rudder: l('方向舵 δr', 'Rudder δr'),
    flap: l('襟翼 δf', 'Flaps δf'),
  })[x]
export function probeLabel(s: Sweep, b: BenchSetup, f: Frame) {
  if (s.derivative) return perturbation(derivativeSpecs[s.derivative.key][0])
  if (s.variable === 'alpha') return l('迎角', 'Angle of attack')
  if (s.variable === 'speed') return l('空速', 'Airspeed')
  if (s.variable === 'time') return l('时间', 'Time')
  return b.test === 'rates' ? axisName(b) + l('杆量', ' stick') : stickName(f)
}

export function format(value: number, digits: number) {
  // Suppress negative zero within half a display increment.
  return (Math.abs(value) < 0.5 * 10 ** -digits ? 0 : value).toFixed(digits)
}

export function probeValue(s: Sweep, x: number) {
  if (s.variable === 'angularRate') return +x.toFixed(2) + '°/s'
  if (s.variable === 'time') return x.toFixed(3) + ' s'
  if (s.variable === 'speed') return +x.toFixed(2) + ' m/s'
  return +x.toFixed(2) + (s.variable === 'alpha' || s.variable === 'beta' ? '°' : '%')
}

export function testNote(f: Frame, b: BenchSetup) {
  if (f.kind === 'wing' && b.test === 'aero' && b.study === 'derivatives')
    return l(
      'Δ 为相对扫描量为零时的变化。局部导数取自游标所在工况。',
      'Δ is the change from zero input. The local slope follows the cursor.',
    )
  if (f.kind === 'wing' && b.test === 'aero' && b.study === 'glide')
    return l(
      '无风、停机、直线滑翔。橙色区间未配平，不参与最优点计算。',
      'Still air with power off. Amber speeds have no trim solution and are excluded.',
    )
  if (b.test === 'rates')
    return b.transient
      ? l('手动飞行，打杆 0.5 秒后回中。', 'Manual flight with a 0.5 s stick pulse.')
      : l('手动飞行，读取打杆 0.25 秒后的响应。', 'Manual flight sampled after 0.25 s of stick input.')
  if (b.test === 'pitch')
    return l(
      '拖动图中五个节点。自稳模式由飞控接管总距。',
      'Drag the five points. Assist manages collective automatically.',
    )
  if (b.test === 'aero')
    return f.kind === 'wing'
      ? l('仅计机翼升阻力。橙色区域表示气流分离。', 'Wing forces only. Amber marks flow separation.')
      : l('固定姿态，编辑阻力面积时切换到对应方向。', 'The test axis follows the drag area you adjust.')
  if (b.transient)
    return f.kind === 'heli'
      ? l(
          '旋翼定速后，从中杆切到目标总距杆位。',
          'With the head up to speed, step from mid stick to the test input.',
        )
      : l('从怠速切到目标油门，观察动力迟滞。', 'Step from idle to the test input to see spool lag.')
  if (f.kind === 'heli')
    return l(
      '手动模式下，总距杆改变螺距，电调维持转速。',
      'In manual flight the stick sets collective and the governor holds head speed.',
    )
  if (f.kind === 'wing' && f.tiltrotor)
    return l(
      '切换垂起与巡航，比较两种构型的动力输出。',
      'Switch between VTOL and cruise to compare the two configurations.',
    )
  return l(
    '固定机体，读取稳定输出。切换到阶跃响应可观察动力迟滞。',
    'Steady output with the airframe fixed. Switch to Step response to see spool lag.',
  )
}

export function testDetail(f: Frame, b: BenchSetup) {
  const detail: string[] = []
  if (b.test === 'rates') {
    detail.push(
      l(
        '每次测量都从相同的无风环境开始，离地 120 m。多旋翼和直升机从悬停初态开始，固定翼从巡航速度开始。ZMO 使用固定翼构型。',
        'Every run starts 120 m above flat ground in still air. Rotors start in a hover, wings at cruise speed. ZMO starts in forward flight.',
      ),
    )
    detail.push(
      f.kind === 'wing'
        ? l(
            '舵量和摇杆 Expo 决定舵面指令，机体角速度还受空速和舵效影响。',
            'Travel and stick expo set the surface command. Airspeed and control authority affect the resulting body rate.',
          )
        : l(
            '摇杆先经过舵量和 Expo，再经 Actual Rates 转成角速度指令。飞控、动力余量和惯量决定实际响应。',
            'Travel and stick expo feed Actual Rates. The controller, available thrust and inertia determine how closely the aircraft follows the target.',
          ),
    )
  } else if (b.test === 'aero' && f.kind === 'wing' && b.study === 'derivatives') {
    detail.push(
      l(
        '点击导数名称选择 27 项中的一项。点击读数标题可把蓝色曲线换成局部导数或初始加速度变化。橙色表示气流分离。',
        'Open the derivative picker to choose from 27 terms. Select a reading to plot its local slope or initial acceleration change in cyan. Amber marks separation.',
      ),
      l(
        'L、Y 对应升力和侧力，ℓ、m、n 分别对应滚转、俯仰、偏航力矩。p、q、r 正方向依次为右滚、抬头、机头向右。',
        'L and Y denote lift and side force. ℓ, m and n denote roll, pitch and yaw moments. Positive p, q and r roll right, pitch up and yaw right.',
      ),
      l(
        '绿色调校项可保存并用于单机试飞。调整俯仰阻尼时，尾翼产生的升力和下洗也会改变。停机阻力、襟翼和气流分离都可能让局部导数偏离洁净构型的模型值。',
        'Green settings can be saved for solo flight. Pitch damping also changes tail lift and downwash. Stopped-engine drag, flaps and separation can shift local slopes away from the clean model values.',
      ),
      l(
        'α 与 β 的导数按弧度计算。角速度先转为 rad/s。q、α̇ 乘以平均弦长 c̄/(2V)，p、r、β̇ 乘以翼展 b/(2V)。V 为真空速，归一化时下限 1.5 m/s。',
        'Angular derivatives use radians. Convert rates to rad/s, then multiply q and α̇ by c̄/(2V), and p, r and β̇ by b/(2V). Here c̄ is mean chord, b span and V true airspeed, floored at 1.5 m/s for normalization.',
      ),
      l(
        '舵效按单位舵面行程计算，100% 对应 1。正升降舵抬头，正副翼右滚，正方向舵右偏。基准是洁净构型的模型参数，游标读数取当前工况的数值微分。',
        'Surface derivatives use normalized travel, with 100% equal to 1. Positive elevator pitches up, aileron rolls right and rudder yaws right. Reference values are clean model parameters. Local slopes come from numerical differences at the cursor.',
      ),
      l(
        '扫描以停机、无地效为条件。Δ 力矩除以相应轴的转动惯量得到角加速度变化，Δ 力除以质量得到线加速度变化。完整时间响应见操控响应。',
        'The sweep assumes power off and no ground effect. Divide moment changes by axis inertia or force changes by mass for instantaneous acceleration changes. Open Controls for full time responses.',
      ),
    )
  } else if (b.test === 'aero' && f.kind === 'wing' && b.study === 'glide') {
    detail.push(
      l(
        '以 0.1 m/s 间隔扫描真空速。每个速度点联合求解迎角、升降舵和下降角 γ，使俯仰力矩归零，L = W cos γ，D = W sin γ。',
        'True airspeed is sampled every 0.1 m/s. At each speed the solver adjusts angle of attack, elevator and descent angle γ for zero pitching moment, L = W cos γ and D = W sin γ.',
      ),
      l(
        '最小下沉让留空时间最长，最佳滑翔让相同高度下的静风航程最远。点击标记跳到相应速度，再选择将配平值带入动导数试验。',
        'Minimum sink maximizes time aloft. Best glide maximizes still-air range per unit height. Jump to either speed, then carry its trim values into a derivative sweep.',
      ),
      l(
        '无风、无地效、零推力，计入停机阻力及所选襟翼和起落架状态。空速过低、舵面到限或气动力不平衡时留空。',
        'The glide uses still air, no ground effect and zero thrust, including stopped-engine drag and the selected flap and gear settings. Infeasible points are omitted.',
      ),
    )
  } else if (b.test === 'aero') {
    detail.push(
      f.kind === 'wing'
        ? l(
            '沿气流方向分解力。升力垂直于来流，阻力与来流平行。使用飞行模型的升阻系数，乘以动压和翼面积，不计发动机推力。',
            'Lift is normal to the airflow and drag is parallel to it. The simulator multiplies each coefficient by dynamic pressure and wing area. Engine thrust is excluded.',
          )
        : l(
            '前飞、侧飞和爬升分别沿机体前方、右方和上方。阻力功率等于该方向的阻力乘以空速，不代表电机耗电。',
            'The test moves forward, right or up along the selected body axis. Drag power is the opposing force times speed. Electrical draw is measured separately.',
          ),
    )
  } else if (b.test === 'pitch') {
    detail.push(
      l(
        '五个杆位的总距角可独立设在 ±14° 内，节点间线性插值。负总距可产生反向推力。与控制器设置共用这一条曲线。',
        'Set each of five stick positions within ±14°. Interpolation is linear and negative pitch can reverse thrust. Controller settings share this curve.',
      ),
    )
  } else {
    detail.push(
      f.kind === 'wing' && f.engine === 'jet'
        ? l(
            '台架维持设定油量。推重比包含剩余燃油质量，功率为尾流动能功率，EGT 为排气温度。增大空速可观察进气动量对净推力的影响。',
            'The stand holds the selected fuel level. Thrust-to-weight includes remaining fuel. Power measures exhaust kinetic energy per second. EGT is exhaust gas temperature. Increase airspeed to see inlet momentum reduce net thrust.',
          )
        : l(
            '台架固定姿态和来流，维持所选剩余电量。推重比用该杆位的推力除以机体重量。功率系数影响能耗，推力系数影响动力输出。改变质量会同比缩放转动惯量。',
            'The stand fixes attitude, airflow and state of charge. Thrust-to-weight uses measured thrust. Rated power scales consumption and rated thrust scales force. Inertia scales with mass.',
          ),
    )
    if (f.cells)
      detail.push(
        l(
          '电流按飞行仪表的电池模型估算，包含机载用电。转速按飞行模型的归一化转速换算。',
          'Current uses the instrument pack model including avionics. RPM is scaled from the simulated shaft speed.',
        ),
      )
  }
  if (b.test === 'power' && b.transient)
    detail.push(
      l(
        '推力响应时间取推力首次完成总变化量 90% 的时刻。起点是已解锁的怠速，直升机从中杆开始。',
        'Thrust t₉₀ marks the first sample to reach 90% of the change in force from idle or mid collective.',
      ),
    )
  if (b.test === 'pitch' || (b.test === 'power' && !b.transient))
    detail.push(
      l(
        '推重比约为 1 的标记取首次向上穿过 1 时最近的采样点。此时机翼升力与飞行姿态可能仍会改变航迹。',
        'The T/W marker uses the sample nearest the first upward crossing of one. Wing lift and attitude also affect the flight path.',
      ),
    )
  detail.push(
    l(
      '对照曲线使用相同试验条件和原厂机体、摇杆参数。试验输入不保存。所有数值来自模拟器，勿用于真机调校。',
      'The reference uses factory airframe and radio settings under identical conditions. Test inputs are temporary. These readings are for simulation only.',
    ),
  )
  return detail
}
