<script lang="ts">
  import { onMount, tick } from 'svelte'
  import Capture from './lib/Capture.svelte'
  import { composeCollage } from './lib/media'
  import {
    forget, linkHash, newAttempt, parseLink, readFrames, readSession, RelayError, remember,
    savedAccess, submitTurn, type Access, type Attempt, type ReturnLink, type Session,
  } from './lib/relay'

  type Page = 'start' | 'loading' | 'capture' | 'return' | 'problem'
  const pendingNotice = 'No submitted photos were found. Check again or retry. If the original request arrives first, it will win.'
  let page: Page = $state('start')
  let people = $state(2)
  let photosPerPerson = $state(1)
  let slots = $state<(Blob | undefined)[]>([])
  let access = $state<Access | null>(null)
  let session = $state<Session | null>(null)
  let attempt: Attempt | null = $state(null)
  let saved = $state<Attempt[]>([])
  let busy = $state(false)
  let message = $state('')
  let copyFeedback = $state<{ kind: Access['kind']; text: string } | null>(null)
  let storageWarning = $state(false)
  let heading = $state<HTMLHeadingElement>()
  let collage = $state('')
  let rendering = $state(false)
  let renderError = $state('')
  let revision = 0
  let expiryTimer: ReturnType<typeof setTimeout> | undefined

  const yourTurn = $derived.by(() => access?.kind === 'invite' ? access.turn : 1)
  const submitted = $derived(slots.filter(Boolean).length)
  const deadline = $derived.by(() => session ? new Date(session.expiresAt).toLocaleString() : '')
  const pendingStart = $derived(saved.find(item => item.pending && item.turn === 1))
  const recentReturn = $derived(saved.find(item => !item.pending))
  const nextLink = $derived.by(() => session?.nextInvite ? {
    kind: 'invite' as const, id: session.id, ...session.nextInvite,
  } : null)

  function go(next: Page, focus = true) {
    const moved = next !== page
    page = next
    if (moved) {
      copyFeedback = null
      if (focus) focusHeading()
    }
  }

  function focusHeading() { void tick().then(() => heading?.focus()) }

  function clearCollage() {
    if (collage) URL.revokeObjectURL(collage)
    collage = ''
    rendering = false
    renderError = ''
  }

  function apply(status: Session) {
    session = status
    people = status.people
    photosPerPerson = status.photosPerPerson
    clearTimeout(expiryTimer)
    expiryTimer = setTimeout(() => {
      if (session === status) fail(new RelayError('expired'))
    }, Math.max(0, Date.parse(status.expiresAt) - Date.now()))
  }

  function begin() {
    slots = Array(photosPerPerson).fill(undefined)
    message = ''
    go('capture')
  }

  function fail(error: unknown) {
    const code = error instanceof RelayError ? error.code : 'network'
    const messages: Record<string, string> = {
      unavailable: 'This link is unavailable or expired.',
      expired: 'This session has expired.',
      invite_used: 'This invite has already been used.',
      rate_limited: 'Too many requests. Give it a moment and try again.',
      invalid_input: 'These photos could not be accepted. Check the slots before trying again.',
      too_large: 'The photos are too large to submit. Replace a photo and try again.',
      network: 'Could not reach the booth. Check your connection and try again.',
    }
    message = messages[code] ?? messages.network
    if (['unavailable', 'expired', 'invite_used'].includes(code)) {
      revision++
      clearTimeout(expiryTimer)
      clearCollage()
      slots = []
      busy = false
      go('problem')
    }
    return code
  }

  function absolute(link: Access) {
    return `${location.origin}/${linkHash(link)}`
  }

  function setLocation(link: Access) {
    history.replaceState(null, '', `/${linkHash(link)}`)
  }

  function showReturn(link: ReturnLink, status: Session) {
    const becameReady = page === 'return' && session?.phase === 'waiting' && status.phase === 'ready'
    if (session?.nextInvite?.token !== status.nextInvite?.token) copyFeedback = null
    const record: Attempt = attempt ?? {
      link, people: status.people, photosPerPerson: status.photosPerPerson, turn: status.yourTurn,
      pending: false, expires: Date.parse(status.expiresAt),
    }
    storageWarning = !remember(record, status)
    saved = savedAccess()
    setLocation(link)
    access = link
    attempt = null
    slots = []
    message = ''
    apply(status)
    go('return')
    if (becameReady) {
      copyFeedback = null
      focusHeading()
    }
    if (status.phase === 'ready' && !collage && !rendering) void renderCollage()
  }

  async function renderCollage() {
    if (access?.kind !== 'return' || !session || rendering) return
    if (Date.now() >= Date.parse(session.expiresAt)) return void fail(new RelayError('expired'))
    const current = revision
    rendering = true
    renderError = ''
    try {
      const { people, photosPerPerson } = session
      const frames = await readFrames(access, people * photosPerPerson)
      if (current !== revision) return
      const blob = await composeCollage(frames, people, photosPerPerson)
      if (current !== revision) return
      collage = URL.createObjectURL(blob)
    } catch (error) {
      if (current !== revision) return
      if (error instanceof RelayError && ['expired', 'unavailable'].includes(error.code)) fail(error)
      else renderError = 'Could not assemble the collage. Try again.'
    } finally {
      if (current === revision) rendering = false
    }
  }

  async function recover(item: Attempt, current: number) {
    try {
      const status = await readSession(item.link)
      if (current === revision) showReturn(item.link, status)
      return true
    } catch (error) {
      if (current !== revision) return true
      if (error instanceof RelayError && error.code === 'unavailable') return false
      fail(error)
      return true
    }
  }

  async function resolveHash() {
    const current = ++revision
    clearCollage()
    clearTimeout(expiryTimer)
    slots = []
    session = null
    attempt = null
    busy = false
    message = ''
    storageWarning = false
    saved = savedAccess()
    access = parseLink(location.hash)
    if (!location.hash) {
      people = 2
      photosPerPerson = 1
      go('start', false)
      return
    }
    if (!access) {
      fail(new RelayError('unavailable'))
      return
    }
    const link = access
    go('loading', false)
    try {
      if (link.kind === 'return') {
        const status = await readSession(link)
        if (current === revision) showReturn(link, status)
        return
      }
      const prior = saved.find(item => item.link.id === link.id && item.turn === link.turn)
      if (prior && await recover(prior, current)) return
      const status = await readSession(link)
      if (current !== revision) return
      apply(status)
      attempt = prior ?? null
      begin()
      if (prior) message = pendingNotice
    } catch (error) {
      if (current !== revision) return
      if (error instanceof RelayError && error.code === 'invite_used') {
        const prior = saved.find(item => item.link.id === link.id && link.kind === 'invite' && item.turn === link.turn)
        if (prior && await recover(prior, current)) return
      }
      if (current === revision) {
        fail(error)
        go('problem')
      }
    } finally {
      if (current === revision && page === 'loading' && message) go('problem')
    }
  }

  async function resume(item: Attempt) {
    const current = ++revision
    attempt = item
    busy = true
    message = ''
    const handled = await recover(item, current)
    if (current !== revision) return
    busy = false
    if (!handled) {
      people = item.people
      photosPerPerson = item.photosPerPerson
      begin()
      message = pendingNotice
    }
  }

  async function checkPending() {
    if (!attempt || busy) return
    const current = revision
    busy = true
    message = ''
    const pending = attempt
    if (!await recover(pending, current) && current === revision) {
      try {
        if (pending.invite) await readSession(pending.invite)
        if (current === revision) message = pendingNotice
      } catch (error) {
        if (current !== revision) return
        const used = error instanceof RelayError && error.code === 'invite_used'
        if ((!used || !await recover(pending, current)) && current === revision) fail(error)
      }
    }
    if (current === revision) busy = false
  }

  async function submit() {
    const frames = slots.filter((slot): slot is Blob => !!slot)
    if (busy || frames.length !== photosPerPerson) return
    if (attempt && Date.now() >= attempt.expires) return void fail(new RelayError('expired'))
    if (!window.confirm(`Share ${photosPerPerson} ${photosPerPerson === 1 ? 'photo' : 'photos'} with this group? This turn is final. ${deadline ? `Access ends ${deadline}.` : 'Access ends 24 hours after the session starts.'} Recovery backups can keep copies longer.`)) return
    const current = revision
    const write = attempt ?? newAttempt(people, photosPerPerson, access?.kind === 'invite' ? access : undefined, session?.expiresAt)
    attempt = write
    storageWarning = !remember(write)
    busy = true
    message = ''
    try {
      const status = await submitTurn(write, frames)
      if (current === revision) showReturn(write.link, status)
    } catch (error) {
      if (current !== revision) return
      if (!(error instanceof RelayError) || !['invalid_input', 'too_large', 'expired'].includes(error.code)) {
        if (await recover(write, current)) return
      }
      if (current === revision) fail(error)
    } finally {
      if (current === revision) busy = false
    }
  }

  async function checkStatus() {
    if (access?.kind !== 'return' || busy) return
    if (session && Date.now() >= Date.parse(session.expiresAt)) return void fail(new RelayError('expired'))
    const current = revision
    const link = access
    busy = true
    message = ''
    try {
      const status = await readSession(link)
      if (current === revision) showReturn(link, status)
    } catch (error) {
      if (current === revision) fail(error)
    } finally {
      if (current === revision) busy = false
    }
  }

  async function copy(link: Access) {
    const current = revision
    const phase = session?.phase
    let text: string
    try {
      await navigator.clipboard.writeText(absolute(link))
      text = link.kind === 'invite' ? 'Invite copied.' : 'Private link copied.'
    } catch {
      text = 'Could not copy automatically. Select and copy the link shown.'
    }
    if (current === revision && phase === session?.phase &&
        (link.kind === 'return' || link.token === session?.nextInvite?.token)) {
      copyFeedback = { kind: link.kind, text }
    }
  }

  function startOver() {
    history.replaceState(null, '', '/')
    go('start')
    void resolveHash()
  }

  function changeSetup() {
    if (submitted && !window.confirm('Change setup and clear the photos from this turn?')) return
    slots = []
    go('start')
  }

  function forgetDevice() {
    if (!access || !window.confirm('Save your private link first. Forget this session on this device?')) return
    if (forget(access.id)) startOver()
    else message = 'This browser did not allow local access to be cleared.'
  }

  function ensureDownload(event: MouseEvent) {
    if (!session || Date.now() >= Date.parse(session.expiresAt)) {
      event.preventDefault()
      fail(new RelayError('expired'))
    }
  }

  function magnet(node: HTMLElement) {
    const available = matchMedia('(hover: hover) and (pointer: fine) and (prefers-reduced-motion: no-preference)')
    const reset = () => { node.style.removeProperty('--magnet-x'); node.style.removeProperty('--magnet-y') }
    const move = (event: PointerEvent) => {
      if (!available.matches || event.pointerType === 'touch' || event.buttons || node.matches(':disabled, :focus-visible')) return reset()
      const rect = node.getBoundingClientRect()
      node.style.setProperty('--magnet-x', `${((event.clientX - rect.left) / rect.width - .5) * 8}px`)
      node.style.setProperty('--magnet-y', `${((event.clientY - rect.top) / rect.height - .5) * 8}px`)
    }
    node.addEventListener('pointermove', move)
    for (const event of ['pointerleave', 'pointerdown', 'blur']) node.addEventListener(event, reset)
    return { destroy() {
      node.removeEventListener('pointermove', move)
      for (const event of ['pointerleave', 'pointerdown', 'blur']) node.removeEventListener(event, reset)
    } }
  }

  function focusReturn() {
    if (page === 'return' && session) void checkStatus()
  }

  onMount(() => {
    void resolveHash()
    return () => { revision++; clearTimeout(expiryTimer); clearCollage() }
  })
</script>

<svelte:window onhashchange={resolveHash} onfocus={focusReturn} />

{#snippet linkField(title: string, link: Access)}
  <div class="link-field">
    <label>{title}<input readonly value={absolute(link)} onclick={(event) => event.currentTarget.select()} /></label>
    <button type="button" class:primary={link.kind === 'invite'} use:magnet onclick={() => copy(link)}><span>{link.kind === 'invite' ? 'Copy invite' : 'Copy private link'}</span></button>
    <p class="copy-feedback" role="status">{copyFeedback?.kind === link.kind ? copyFeedback.text : ''}</p>
  </div>
{/snippet}

<main class="shell">
  <header class="masthead">
    <div><span class="mark" aria-hidden="true"></span><strong>MONOPIC</strong></div>
    <span>PHOTO GRID / WEB BOOTH</span>
  </header>
  <div class="workspace">
    <section class="panel setup">
      <p class="label">001 / {page === 'start' ? 'CONFIGURE' : 'SESSION'}</p>
      {#if page === 'start'}
        <div class="setup-title">
          <p class="label">ONE COLLAGE. SEPARATE CAMERAS.</p>
          <h1 bind:this={heading} tabindex="-1">MONOPIC</h1>
        </div>
        <p>Take your photos, pass the invite, and download one collage together.</p>
        <div class="setting">
          <label for="people">People</label>
          <select id="people" bind:value={people}><option value={2}>2 people</option><option value={3}>3 people</option></select>
        </div>
        <div class="setting">
          <label for="photos-per-person">Photos per person</label>
          <select id="photos-per-person" bind:value={photosPerPerson}>
            {#each [1, 2, 3, 4] as photos}<option value={photos}>{photos} {photos === 1 ? 'photo' : 'photos'}</option>{/each}
          </select>
        </div>
        <p class="label" aria-live="polite">{photosPerPerson} {photosPerPerson === 1 ? 'ROW' : 'ROWS'} × {people} COLUMNS</p>
        <p class="muted">Everyone takes the same number of photos. Matching shots sit side by side. Links expire after 24 hours.</p>
        <button class="primary" type="button" use:magnet onclick={begin} disabled={busy}><span>Set up capture</span></button>
        {#if pendingStart}<button type="button" onclick={() => resume(pendingStart!)} disabled={busy}>Resume pending start</button>{/if}
        {#if recentReturn}<a class="text-link" href={linkHash(recentReturn.link)}>Open last private link</a>{/if}
      {:else if page === 'capture'}
        <h1 class="step-title" bind:this={heading} tabindex="-1">Capture</h1>
        <p>Turn {yourTurn} of {people}. Fill {photosPerPerson} {photosPerPerson === 1 ? 'slot' : 'slots'} to continue.</p>
        <p class="muted">Refreshing loses unsubmitted photos.</p>
        {#if deadline}<p class="muted">Access ends {deadline}.</p>{/if}
        {#if !access && !attempt}<button type="button" onclick={changeSetup} disabled={busy}>Change setup</button>{/if}
        {#if attempt}<button type="button" onclick={checkPending} disabled={busy}>Check again</button>{/if}
      {:else if page === 'return' && session}
        <h1 class="step-title" bind:this={heading} tabindex="-1">{session.phase === 'ready' ? 'Your collage' : 'Pass it on'}</h1>
        <p>{session.submittedTurns} of {session.people} people finished.</p>
        <p class="muted">Access ends {deadline}.</p>
      {:else}
        <h1 class="step-title" bind:this={heading} tabindex="-1">{page === 'loading' ? 'Checking link' : 'Link status'}</h1>
        {#if page === 'problem'}
          {#if access}<button type="button" onclick={resolveHash}>Check link again</button>{/if}
          <button type="button" onclick={startOver}>Start a new collage</button>
        {/if}
      {/if}
      {#if message}<p class="notice" role="alert">{message}</p>{/if}
      {#if storageWarning}
        <p class="notice">This device could not save access. {page === 'return' ? 'Copy your private link before leaving.' : 'Keep this tab open until your private link appears.'}</p>
      {/if}
    </section>
    {#if page === 'capture'}
      <Capture count={photosPerPerson} frames={slots} disabled={busy} onframes={(value) => slots = value}>
        {#snippet actions(processing)}
          <button class="primary" type="button" use:magnet onclick={submit} disabled={busy || processing || submitted !== photosPerPerson}><span>{busy ? 'Submitting…' : 'Submit photos'}</span></button>
        {/snippet}
      </Capture>
    {:else}
    <section class="panel stage">
      <p class="label">002 / {page === 'return' ? session?.phase === 'ready' ? 'COLLAGE' : 'HANDOFF' : 'VIEWFINDER'} <span>{page === 'return' ? session?.phase.toUpperCase() : 'STANDBY'}</span></p>
      {#if page === 'return' && session && access?.kind === 'return'}
        {#if session.phase === 'ready'}
          {#if collage}
            <img class="collage" src={collage} alt={`Completed collage: ${photosPerPerson} ${photosPerPerson === 1 ? 'row' : 'rows'} by ${people} columns`} />
            <a class="button primary" use:magnet href={collage} download="monopic-collage.jpg" onclick={ensureDownload}><span>Download JPEG</span></a>
            <a class="text-link" href={collage} target="_blank" rel="noopener" onclick={ensureDownload}>Open JPEG for native saving</a>
          {:else if renderError}
            <p role="alert">{renderError}</p>
            <button type="button" onclick={renderCollage}>Retry collage</button>
          {:else}
            <p role="status">Assembling your collage…</p>
          {/if}
        {:else if nextLink}
          <p>Send this one-time invite to the next person. Anyone with it can take the turn.</p>
          {@render linkField('Share this invite', nextLink)}
        {:else}
          <p>Waiting for the next person to finish.</p>
        {/if}
        <p>Keep your private link to come back. Don’t share it.</p>
        {@render linkField('Your private return link', access)}
      {:else}
        <div class="finder idle" aria-hidden="true"><span class="target"></span></div>
        <p class="label caption">FIG. 01 — SHARED CONTACT SHEET</p>
      {/if}
    </section>
    <section class="panel queue">
      <p class="label">003 / FRAME QUEUE</p>
      {#each { length: people } as _, i}
        <p class="queue-row"><span>TURN {String(i + 1).padStart(2, '0')}</span><strong>{photosPerPerson} {photosPerPerson === 1 ? 'PHOTO' : 'PHOTOS'}</strong></p>
      {/each}
      {#if page === 'return' && session}
        {#if session.phase === 'waiting'}<button type="button" onclick={checkStatus} aria-disabled={busy}>{busy ? 'Checking…' : 'Check status'}</button>{/if}
        <button type="button" onclick={forgetDevice}>Forget this device</button>
        <p class="muted retention">Live photos are removed on an hourly schedule. Temporary recovery backups may retain copies.</p>
      {/if}
    </section>
    {/if}
  </div>
  <footer class="telemetry" class:quiet={page === 'start' || (page === 'capture' && submitted === photosPerPerson && !busy) || (page === 'return' && Boolean(nextLink || collage))}>
    <span>{page === 'return' ? session?.phase === 'ready' ? '03 / COLLAGE' : '02 / HANDOFF' : page === 'capture' ? '01 / CAPTURE' : '00 / SETUP'}</span>
    <strong>{page === 'capture' ? `${submitted} / ${photosPerPerson} FRAMES READY` : `${photosPerPerson} × ${people} GRID · ${people * photosPerPerson} PHOTOS`}</strong>
  </footer>
</main>
