// Shared Chromium launch settings for local WebGPU render tests. In normal
// interactive use the application never changes browser or driver settings.
export function browserOptions(){
  const vulkan=process.env.SOAR_GPU==='vulkan'||process.env.SOAR_GPU==='1'
  return {
    executablePath:process.env.CHROME || undefined,
    args:vulkan?['--enable-gpu','--use-angle=vulkan','--enable-features=Vulkan','--disable-vulkan-surface','--enable-unsafe-webgpu','--disable-dev-shm-usage']:
      ['--enable-gpu'],
  }
}
