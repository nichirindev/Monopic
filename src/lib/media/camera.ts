export async function openCamera(
  video: HTMLVideoElement,
  signal: AbortSignal,
  onInterrupted: (message: string) => void,
): Promise<void> {
  if (!navigator.mediaDevices?.getUserMedia) {
    throw new Error('Camera access needs HTTPS or localhost. You can upload a photo instead.')
  }

  signal.throwIfAborted()
  let stream: MediaStream
  try {
    stream = await navigator.mediaDevices.getUserMedia({
      video: { facingMode: { ideal: 'user' } },
      audio: false,
    })
  } catch (error) {
    switch ((error as DOMException).name) {
      case 'NotAllowedError':
        throw new Error('Camera access was blocked. Allow it in your browser settings or upload a photo.')
      case 'NotFoundError':
        throw new Error('No camera was found. Connect one or upload a photo.')
      default:
        throw new Error('Could not open the camera. Close other apps using it, try again, or upload a photo.')
    }
  }

  const tracks = stream.getTracks()
  const stopped = new AbortController()
  function stop() {
    stopped.abort()
    signal.removeEventListener('abort', stop)
    for (const track of tracks) track.stop()
    if (video.srcObject === stream) video.srcObject = null
  }
  signal.addEventListener('abort', stop, { once: true })
  if (signal.aborted) {
    stop()
    signal.throwIfAborted()
  }

  let ready = false
  const interrupted = 'The camera stopped. Start it again or upload a photo.'
  try {
    await new Promise<void>((resolve, reject) => {
      const timeout = window.setTimeout(() => fail('No camera image appeared. Try again or upload a photo.'), 10_000)
      function fail(message: string) {
        if (stopped.signal.aborted) return
        reject(new Error(message))
        stop()
        if (ready) onInterrupted(message)
      }
      function checkFrame() {
        if (ready || !video.videoWidth || !video.videoHeight || video.paused ||
            video.readyState < HTMLMediaElement.HAVE_CURRENT_DATA) return
        ready = true
        window.clearTimeout(timeout)
        resolve()
      }
      stopped.signal.addEventListener('abort', () => {
        window.clearTimeout(timeout)
        reject(signal.reason ?? new Error(interrupted))
      }, { once: true })
      const options = { signal: stopped.signal }
      for (const track of tracks) {
        track.addEventListener('ended', () => fail(interrupted), options)
        track.addEventListener('mute', () => { if (ready) fail(interrupted) }, options)
      }
      video.addEventListener('error', () => fail(interrupted), options)
      video.addEventListener('loadeddata', checkFrame, options)
      video.addEventListener('playing', checkFrame, options)
      if (!stream.getVideoTracks().some((track) => track.readyState === 'live')) {
        fail(interrupted)
        return
      }
      video.srcObject = stream
      video.play().then(checkFrame, () => fail('Could not show the camera image. Try again or upload a photo.'))
    })
  } catch (error) {
    if (!stopped.signal.aborted) stop()
    throw error
  }
}
