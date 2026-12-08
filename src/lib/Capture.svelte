<script lang="ts">
  import { onDestroy, untrack, type Snippet } from 'svelte'
  import { cameraPosition, captureFrame, normalizeUpload, openCamera } from './media'

  let { count, frames, disabled, onframes, actions }: {
    count: number
    frames: (Blob | undefined)[]
    disabled: boolean
    onframes: (value: (Blob | undefined)[]) => void
    actions?: Snippet<[boolean]>
  } = $props()

  let video: HTMLVideoElement
  let mainButton: HTMLButtonElement
  let controller: AbortController | undefined
  let alive = true
  let selected = $state(0)
  let camera = $state<'idle' | 'starting' | 'live'>('idle')
  let position = $state('50% 50%')
  let showCrop = $state(true)
  let busy = $state(false)
  let cameraError = $state('')
  let frameError = $state('')
  let notice = $state('')
  let previews: (string | undefined)[] = $state([])
  let preview = $derived(showCrop ? previews[selected] : undefined)
  let live = $derived(camera === 'live' && !preview)
  let number = $derived(String(selected + 1).padStart(2, '0'))

  $effect(() => {
    const urls = frames.map((frame) => frame && URL.createObjectURL(frame))
    previews = urls
    return () => {
      for (const url of urls) if (url) URL.revokeObjectURL(url)
    }
  })

  $effect(() => {
    if (disabled) untrack(stopCamera)
    if (selected >= count) selected = 0
  })

  onDestroy(() => {
    alive = false
    controller?.abort()
  })

  function stopCamera() {
    controller?.abort()
    controller = undefined
    camera = 'idle'
    showCrop = true
  }

  async function fitCamera() {
    const request = controller
    if (!request || !video.videoWidth || !video.videoHeight) return
    try {
      const next = await cameraPosition(video)
      if (controller === request) position = next
    } catch {
      if (controller === request) {
        stopCamera()
        cameraError = 'Could not prepare the viewfinder. Try again or upload a photo.'
      }
    }
  }

  async function startCamera() {
    if (disabled || busy || camera === 'starting' || document.hidden) return
    if (camera === 'live') {
      showCrop = false
      return
    }
    const request = new AbortController()
    controller = request
    camera = 'starting'
    cameraError = ''
    try {
      await openCamera(video, request.signal, (message) => {
        if (controller !== request) return
        stopCamera()
        cameraError = message
      })
      if (controller === request) {
        await fitCamera()
        if (controller !== request) return
        camera = 'live'
        showCrop = false
      }
    } catch (error) {
      if (controller !== request) return
      stopCamera()
      cameraError = (error as Error).message
    }
  }

  function selectSlot(index: number) {
    selected = index
    frameError = ''
    showCrop = true
  }

  async function saveFrame(create: () => Promise<Blob>) {
    if (busy || disabled) return
    const slot = selected
    const draft = frames
    busy = true
    frameError = ''
    notice = ''
    try {
      const frame = await create()
      if (!alive || disabled || draft !== frames || slot >= count) return
      const next = Array.from({ length: count }, (_, index) => index === slot ? frame : frames[index])
      onframes(next)
      showCrop = true
      notice = `Frame ${slot + 1} ready.`
    } catch (error) {
      if (alive && !disabled && draft === frames) frameError = `Frame ${slot + 1}: ${(error as Error).message}`
    } finally {
      busy = false
    }
  }

  function upload(event: Event) {
    const input = event.currentTarget as HTMLInputElement
    const file = input.files?.[0]
    input.value = ''
    if (file) void saveFrame(() => normalizeUpload(file))
  }

  function moveShutter(event: PointerEvent & { currentTarget: HTMLButtonElement }) {
    if (!live || busy || event.pointerType !== 'mouse' || event.buttons ||
        !matchMedia('(hover: hover) and (pointer: fine) and (prefers-reduced-motion: no-preference)').matches) return
    const { left, top, width, height } = event.currentTarget.getBoundingClientRect()
    const x = event.clientX - left - width / 2
    const y = event.clientY - top - height / 2
    const scale = Math.max(width, height, Math.hypot(x, y) * 2)
    event.currentTarget.style.setProperty('--shutter-shift', `${8 * x / scale}px ${8 * y / scale}px`)
  }

  function resetShutter(event: Event & { currentTarget: HTMLButtonElement }) {
    event.currentTarget.style.removeProperty('--shutter-shift')
  }
</script>

<svelte:document onvisibilitychange={() => { if (document.hidden) stopCamera() }} />
<svelte:window onpagehide={stopCamera} />

<section class="panel stage" aria-label="Viewfinder">
  <p class="label">002 / VIEWFINDER <span class:live-readout={live}>{live ? 'LIVE' : preview ? 'CROP PREVIEW' : camera === 'starting' ? 'OPENING' : 'STANDBY'}</span></p>
  <div class="finder" class:idle={!live && !preview} class:live>
    <!-- The live feed has no audio; the crop preview is the final row. -->
    <!-- svelte-ignore a11y_media_has_caption -->
    <video bind:this={video} muted playsinline class:visible={live} style:object-position={position} onresize={fitCamera} aria-hidden={!live} aria-label="Live camera view"></video>
    {#if preview}
      <img src={preview} alt={`Frame ${selected + 1} square crop`} />
    {:else if !live}
      <span class="target" aria-hidden="true"></span>
    {/if}
  </div>
  <p class="label">FRAME {number} / {String(count).padStart(2, '0')}</p>
  <div class="capture-actions">
    <button bind:this={mainButton} class:shutter={live} type="button" disabled={disabled} aria-disabled={busy || camera === 'starting'}
      onclick={live ? () => saveFrame(() => captureFrame(video)) : startCamera}
      onpointermove={moveShutter} onpointerleave={resetShutter} onpointerdown={resetShutter} onblur={resetShutter}>
      {#if live}
        <span aria-hidden="true"></span>{frames[selected] ? 'Retake photo' : 'Take photo'}
      {:else}
        {camera === 'live' ? 'Show camera' : camera === 'starting' ? 'Opening camera…' : 'Start camera'}
      {/if}
    </button>
    {#if camera !== 'idle'}
      <button type="button" disabled={disabled} onclick={() => { stopCamera(); mainButton.focus() }}>{camera === 'starting' ? 'Cancel camera' : 'Stop camera'}</button>
    {/if}
    <label class="file-button" class:unavailable={disabled || busy}>
      <input class="sr-only" type="file" accept="image/jpeg,image/png,.jpg,.jpeg,.png" disabled={disabled || busy} onchange={upload} />
      {frames[selected] ? 'Replace from file' : 'Upload photo'}
    </label>
  </div>
  {#if cameraError}<p class="message" role="alert">{cameraError}</p>{/if}
  {#if frameError}<p class="message" role="alert">{frameError}</p>{/if}
  <p class="sr-only" role="status">{busy ? `Preparing frame ${selected + 1}.` : camera === 'starting' ? 'Opening camera.' : notice}</p>
</section>

<section class="panel queue" aria-label="Photo slots">
  <p class="label">003 / FRAME QUEUE</p>
  {#each { length: count } as _, index}
    <button class="slot" type="button" aria-pressed={selected === index} disabled={disabled || busy} onclick={() => selectSlot(index)}>
      {#if previews[index]}
        <img src={previews[index]} alt="" />
      {:else}
        <span class="empty" aria-hidden="true">+</span>
      {/if}
      <span>Frame {String(index + 1).padStart(2, '0')}<small>{frames[index] ? 'Ready' : 'Empty'}{selected === index ? ' · Selected' : ''}</small></span>
    </button>
  {/each}
  {@render actions?.(busy)}
</section>

<style>
  video, .finder img { position: absolute; inset: 0; width: 100%; height: 100%; object-fit: cover; }
  video { opacity: 0; pointer-events: none; }
  video.visible { opacity: 1; }
  .live-readout { color: var(--signal); }
  .capture-actions { display: flex; flex-wrap: wrap; align-items: center; gap: 8px; }
  button, .file-button { min-height: 44px; border: 1px solid var(--control); background: var(--canvas); color: var(--ink); padding: 8px 12px; cursor: pointer; }
  .file-button { position: relative; display: inline-flex; align-items: center; }
  .file-button:has(:focus-visible) { outline: 2px solid var(--ink); outline-offset: 3px; box-shadow: 0 0 0 5px var(--canvas); }
  button:disabled, button[aria-disabled='true'], .unavailable { color: var(--muted); cursor: default; }
  .shutter { display: inline-flex; align-items: center; text-align: left; gap: 10px; }
  .shutter > span { width: 24px; aspect-ratio: 1; border: 2px solid currentColor; border-radius: 50%; box-shadow: inset 0 0 0 3px var(--canvas), inset 0 0 0 4px currentColor; }
  @media (hover: hover) and (pointer: fine) and (prefers-reduced-motion: no-preference) {
    .shutter > span { transition: translate 140ms ease-out; }
    .shutter:not(:focus-visible):not(:disabled) > span { translate: var(--shutter-shift, 0 0); }
  }
  .slot { width: 100%; display: flex; align-items: center; gap: 12px; text-align: left; }
  .slot[aria-pressed='true'] { border-color: var(--ink); }
  .slot img, .empty { flex: 0 0 44px; width: 44px; height: 44px; }
  .empty { display: grid; place-items: center; border: 1px solid var(--line); color: var(--muted); }
  .slot small { display: block; color: var(--muted); }
  .message { padding-inline-start: 12px; border-inline-start: 2px solid var(--signal); }
</style>
