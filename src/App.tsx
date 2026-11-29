import { FormEvent, useEffect, useMemo, useState } from 'react'
import {
  ArrowRight,
  CalendarDays,
  Check,
  CheckCircle2,
  ChevronRight,
  Download,
  Heart,
  ImagePlus,
  LockKeyhole,
  Image,
  Mail,
  Pencil,
  Plus,
  Sparkles,
  Trash2,
  Upload,
  X,
} from 'lucide-react'
import {
  CalendarItem,
  AlbumEntry,
  createLocalBackup,
  applySharedState,
  LetterEntry,
  PlanEntry,
  loadHeroImage,
  loadCalendar,
  loadAlbum,
  loadAlbumImage,
  loadLetters,
  loadPlans,
  loadProfile,
  Profile,
  removeHeroImage,
  removeAlbumImage,
  restoreLocalBackup,
  saveAlbum,
  saveAlbumImage,
  saveCalendar,
  saveHeroImage,
  saveLetters,
  savePlans,
  saveProfile,
  loadRemoteState,
  syncLocalMediaToServer,
  queueRemoteSync,
} from './storage'

const features = [
  { icon: CalendarDays, title: '共同日历', copy: '把重要的日子，留在同一页。', accent: '#b87991' },
  { icon: Heart, title: '心情信箱', copy: '那些想说的话，不必等到特别的日子。', accent: '#b58e72' },
  { icon: ImagePlus, title: '我们的相册', copy: '收藏一起走过的光景。', accent: '#7c9290' },
  { icon: Sparkles, title: '小小约定', copy: '把未来，写成可以抵达的日常。', accent: '#8b83a0' },
]

const moods = ['平静', '愉快', '想念', '疲惫', '感激']

function localDateString(date: Date) {
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`
}

function daysBetween(start: string, end: Date) {
  const parsed = new Date(`${start}T00:00:00`)
  if (Number.isNaN(parsed.getTime())) return 0
  return Math.max(0, Math.floor((new Date(end.getFullYear(), end.getMonth(), end.getDate()).getTime() - parsed.getTime()) / 86400000) + 1)
}

function daysUntil(date: string, today: Date) {
  if (!date) return 0
  const [year, month, day] = date.split('-').map(Number)
  if (!year || !month || !day) return 0
  let target = new Date(today.getFullYear(), month - 1, day)
  const todayAtMidnight = new Date(today.getFullYear(), today.getMonth(), today.getDate())
  if (target < todayAtMidnight) target = new Date(today.getFullYear() + 1, month - 1, day)
  return Math.ceil((target.getTime() - todayAtMidnight.getTime()) / 86400000)
}

function App() {
  const [profile, setProfile] = useState<Profile>(() => loadProfile())
  const [unlocked, setUnlocked] = useState(false)
  const [authReady, setAuthReady] = useState(false)
  const [authConfigured, setAuthConfigured] = useState(true)
  const [password, setPassword] = useState('')
  const [passwordError, setPasswordError] = useState('')
  const [editing, setEditing] = useState(false)
  const [draft, setDraft] = useState(profile)
  const [heroImage, setHeroImage] = useState<string | null>(null)
  const [imageBusy, setImageBusy] = useState(false)
  const [saved, setSaved] = useState(false)
  const [calendarOpen, setCalendarOpen] = useState(false)
  const [calendarItems, setCalendarItems] = useState<CalendarItem[]>(() => loadCalendar())
  const [calendarDraft, setCalendarDraft] = useState({ title: '', date: '', note: '' })
  const [editingCalendarId, setEditingCalendarId] = useState<string | null>(null)
  const [lettersOpen, setLettersOpen] = useState(false)
  const [letters, setLetters] = useState<LetterEntry[]>(() => loadLetters())
  const [letterDraft, setLetterDraft] = useState({ date: localDateString(new Date()), mood: '平静', body: '' })
  const [editingLetterId, setEditingLetterId] = useState<string | null>(null)
  const [albumOpen, setAlbumOpen] = useState(false)
  const [albumItems, setAlbumItems] = useState<AlbumEntry[]>(() => loadAlbum())
  const [albumUrls, setAlbumUrls] = useState<Record<string, string>>({})
  const [albumDraft, setAlbumDraft] = useState({ date: localDateString(new Date()), caption: '' })
  const [albumFile, setAlbumFile] = useState<File | null>(null)
  const [editingAlbumId, setEditingAlbumId] = useState<string | null>(null)
  const [albumBusy, setAlbumBusy] = useState(false)
  const [plansOpen, setPlansOpen] = useState(false)
  const [backupOpen, setBackupOpen] = useState(false)
  const [backupBusy, setBackupBusy] = useState(false)
  const [backupMessage, setBackupMessage] = useState('')
  const [sharedReady, setSharedReady] = useState(false)
  const [plans, setPlans] = useState<PlanEntry[]>(() => loadPlans())
  const [planDraft, setPlanDraft] = useState({ title: '', date: '', note: '' })
  const [editingPlanId, setEditingPlanId] = useState<string | null>(null)
  const today = useMemo(() => new Date(), [])
  const togetherDays = daysBetween(profile.relationshipDate, today)
  const countdown = daysUntil(profile.nextAnniversary, today)

  useEffect(() => {
    let active = true
    fetch('/api/auth/status', { cache: 'no-store' })
      .then(async (response) => {
        if (!response.ok) throw new Error('暂时无法连接到 Only Us。')
        return await response.json() as { configured: boolean; authenticated: boolean }
      })
      .then((status) => {
        if (!active) return
        setAuthConfigured(status.configured)
        setUnlocked(status.authenticated)
        setAuthReady(true)
      })
      .catch(() => {
        if (!active) return
        setPasswordError('无法连接到共享空间，请确认 Mac 上的 Only Us 正在运行。')
        setAuthReady(true)
      })
    return () => { active = false }
  }, [])

  useEffect(() => {
    if (!unlocked) return
    let active = true
    loadHeroImage().then((url) => {
      if (active) setHeroImage(url)
      else if (url) URL.revokeObjectURL(url)
    }).catch(() => undefined)
    return () => {
      active = false
      if (heroImage) URL.revokeObjectURL(heroImage)
    }
  }, [unlocked])

  useEffect(() => {
    if (!unlocked) return
    let active = true
    const hydrate = async () => {
      try {
        const remote = await loadRemoteState()
        if (!active) return
        if (remote) {
          applySharedState(remote)
          setProfile(remote.profile)
          setDraft(remote.profile)
          setCalendarItems(remote.calendar)
          setLetters(remote.letters)
          setAlbumItems(remote.album)
          setPlans(remote.plans)
        } else {
          await syncLocalMediaToServer()
          queueRemoteSync()
        }
      } catch {
        // The app remains usable offline and will retry on the next save.
      } finally {
        if (active) setSharedReady(true)
      }
    }
    void hydrate()
    return () => { active = false }
  }, [unlocked])

  useEffect(() => {
    if (!unlocked || !sharedReady) return
    const refresh = async () => {
      try {
        const remote = await loadRemoteState()
        if (!remote) return
        applySharedState(remote)
        setProfile(remote.profile)
        setCalendarItems(remote.calendar)
        setLetters(remote.letters)
        setAlbumItems(remote.album)
        setPlans(remote.plans)
      } catch {
        // Keep the current view available when the Mac is briefly offline.
      }
    }
    const interval = window.setInterval(() => { void refresh() }, 8000)
    return () => window.clearInterval(interval)
  }, [unlocked, sharedReady])

  async function unlock(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    setPasswordError('')
    try {
      const response = await fetch('/api/auth/login', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ password }),
      })
      if (response.ok) {
        setPassword('')
        setUnlocked(true)
        setSharedReady(false)
        return
      }
      setPasswordError(response.status === 429 ? '尝试次数过多，请稍后再试。' : response.status === 503 ? '请先在 Mac 上完成访问口令设置。' : '口令未通过，请再试一次。')
    } catch {
      setPasswordError('无法连接到共享空间，请确认 Mac 上的 Only Us 正在运行。')
    }
  }

  async function logout() {
    await fetch('/api/auth/logout', { method: 'POST' }).catch(() => undefined)
    setUnlocked(false)
    setSharedReady(false)
  }

  function openEditor() {
    setDraft(profile)
    setSaved(false)
    setEditing(true)
  }

  async function chooseImage(file?: File) {
    if (!file || !file.type.startsWith('image/')) return
    setImageBusy(true)
    try {
      await saveHeroImage(file)
      setHeroImage((previous) => {
        if (previous) URL.revokeObjectURL(previous)
        return URL.createObjectURL(file)
      })
    } finally {
      setImageBusy(false)
    }
  }

  async function clearImage() {
    await removeHeroImage()
    setHeroImage((previous) => {
      if (previous) URL.revokeObjectURL(previous)
      return null
    })
  }

  function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const { entryPassword: _legacyPassword, ...safeProfile } = draft
    saveProfile(safeProfile)
    setProfile(safeProfile)
    setSaved(true)
    window.setTimeout(() => setEditing(false), 500)
  }

  function openCalendar() {
    setCalendarOpen(true)
    setEditingCalendarId(null)
    setCalendarDraft({ title: '', date: '', note: '' })
  }

  function closeCalendar() {
    setCalendarOpen(false)
    setEditingCalendarId(null)
  }

  function saveCalendarItem(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const nextItem: CalendarItem = {
      id: editingCalendarId ?? `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
      ...calendarDraft,
    }
    const nextItems = editingCalendarId
      ? calendarItems.map((item) => item.id === editingCalendarId ? nextItem : item)
      : [...calendarItems, nextItem]
    const sortedItems = [...nextItems].sort((a, b) => a.date.localeCompare(b.date))
    saveCalendar(sortedItems)
    setCalendarItems(sortedItems)
    setCalendarDraft({ title: '', date: '', note: '' })
    setEditingCalendarId(null)
  }

  function editCalendarItem(item: CalendarItem) {
    setEditingCalendarId(item.id)
    setCalendarDraft({ title: item.title, date: item.date, note: item.note })
  }

  function deleteCalendarItem(id: string) {
    const nextItems = calendarItems.filter((item) => item.id !== id)
    saveCalendar(nextItems)
    setCalendarItems(nextItems)
    if (editingCalendarId === id) {
      setEditingCalendarId(null)
      setCalendarDraft({ title: '', date: '', note: '' })
    }
  }

  function calendarDistance(date: string) {
    const target = new Date(`${date}T00:00:00`)
    const todayAtMidnight = new Date(today.getFullYear(), today.getMonth(), today.getDate())
    const difference = Math.round((target.getTime() - todayAtMidnight.getTime()) / 86400000)
    if (difference === 0) return '就是今天'
    if (difference > 0) return `还有 ${difference} 天`
    return `已过 ${Math.abs(difference)} 天`
  }

  function formatCalendarDate(date: string) {
    const target = new Date(`${date}T00:00:00`)
    return Number.isNaN(target.getTime()) ? date : new Intl.DateTimeFormat('zh-CN', { year: 'numeric', month: 'long', day: 'numeric', weekday: 'short' }).format(target)
  }

  function openLetters() {
    setLettersOpen(true)
    setEditingLetterId(null)
    setLetterDraft({ date: localDateString(new Date()), mood: '平静', body: '' })
  }

  function closeLetters() {
    setLettersOpen(false)
    setEditingLetterId(null)
  }

  function saveLetter(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const entry: LetterEntry = {
      id: editingLetterId ?? `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
      ...letterDraft,
    }
    const nextLetters = editingLetterId
      ? letters.map((item) => item.id === editingLetterId ? entry : item)
      : [...letters, entry]
    const sortedLetters = [...nextLetters].sort((a, b) => b.date.localeCompare(a.date) || b.id.localeCompare(a.id))
    saveLetters(sortedLetters)
    setLetters(sortedLetters)
    setLetterDraft({ date: localDateString(new Date()), mood: '平静', body: '' })
    setEditingLetterId(null)
  }

  function editLetter(entry: LetterEntry) {
    setEditingLetterId(entry.id)
    setLetterDraft({ date: entry.date, mood: entry.mood, body: entry.body })
  }

  function deleteLetter(id: string) {
    const nextLetters = letters.filter((entry) => entry.id !== id)
    saveLetters(nextLetters)
    setLetters(nextLetters)
    if (editingLetterId === id) {
      setEditingLetterId(null)
      setLetterDraft({ date: localDateString(new Date()), mood: '平静', body: '' })
    }
  }

  function formatLetterDate(date: string) {
    const parsed = new Date(`${date}T00:00:00`)
    return Number.isNaN(parsed.getTime()) ? date : new Intl.DateTimeFormat('zh-CN', { year: 'numeric', month: 'long', day: 'numeric', weekday: 'short' }).format(parsed)
  }

  async function openAlbum() {
    setAlbumOpen(true)
    setEditingAlbumId(null)
    setAlbumFile(null)
    setAlbumDraft({ date: localDateString(new Date()), caption: '' })
    const loaded = await Promise.all(albumItems.map(async (item) => [item.id, await loadAlbumImage(item.id)] as const))
    setAlbumUrls(Object.fromEntries(loaded.filter((entry): entry is [string, string] => Boolean(entry[1]))))
  }

  function closeAlbum() {
    Object.values(albumUrls).forEach((url) => URL.revokeObjectURL(url))
    setAlbumUrls({})
    setAlbumOpen(false)
    setEditingAlbumId(null)
    setAlbumFile(null)
  }

  async function saveAlbumEntry(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (!editingAlbumId && !albumFile) return
    setAlbumBusy(true)
    try {
      const id = editingAlbumId ?? `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`
      if (albumFile) {
        await saveAlbumImage(id, albumFile)
        const nextUrl = URL.createObjectURL(albumFile)
        setAlbumUrls((previous) => {
          if (previous[id]) URL.revokeObjectURL(previous[id])
          return { ...previous, [id]: nextUrl }
        })
      }
      const entry: AlbumEntry = { id, ...albumDraft }
      const nextItems = editingAlbumId ? albumItems.map((item) => item.id === id ? entry : item) : [entry, ...albumItems]
      const sortedItems = [...nextItems].sort((a, b) => b.date.localeCompare(a.date) || b.id.localeCompare(a.id))
      saveAlbum(sortedItems)
      setAlbumItems(sortedItems)
      setAlbumDraft({ date: localDateString(new Date()), caption: '' })
      setAlbumFile(null)
      setEditingAlbumId(null)
    } finally {
      setAlbumBusy(false)
    }
  }

  function editAlbumEntry(entry: AlbumEntry) {
    setEditingAlbumId(entry.id)
    setAlbumDraft({ date: entry.date, caption: entry.caption })
    setAlbumFile(null)
  }

  async function deleteAlbumEntry(id: string) {
    await removeAlbumImage(id)
    const nextItems = albumItems.filter((entry) => entry.id !== id)
    saveAlbum(nextItems)
    setAlbumItems(nextItems)
    if (albumUrls[id]) URL.revokeObjectURL(albumUrls[id])
    setAlbumUrls((previous) => { const next = { ...previous }; delete next[id]; return next })
    if (editingAlbumId === id) {
      setEditingAlbumId(null)
      setAlbumFile(null)
      setAlbumDraft({ date: localDateString(new Date()), caption: '' })
    }
  }

  function openPlans() {
    setPlansOpen(true)
    setEditingPlanId(null)
    setPlanDraft({ title: '', date: '', note: '' })
  }

  function closePlans() {
    setPlansOpen(false)
    setEditingPlanId(null)
  }

  function sortPlans(items: PlanEntry[]) {
    return [...items].sort((a, b) => Number(a.completed) - Number(b.completed) || (a.date || '9999-12-31').localeCompare(b.date || '9999-12-31') || a.title.localeCompare(b.title, 'zh-CN'))
  }

  function savePlan(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const entry: PlanEntry = {
      id: editingPlanId ?? `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
      ...planDraft,
      completed: editingPlanId ? plans.find((item) => item.id === editingPlanId)?.completed ?? false : false,
    }
    const nextPlans = sortPlans(editingPlanId ? plans.map((item) => item.id === editingPlanId ? entry : item) : [...plans, entry])
    savePlans(nextPlans)
    setPlans(nextPlans)
    setPlanDraft({ title: '', date: '', note: '' })
    setEditingPlanId(null)
  }

  function editPlan(entry: PlanEntry) {
    setEditingPlanId(entry.id)
    setPlanDraft({ title: entry.title, date: entry.date, note: entry.note })
  }

  function togglePlan(id: string) {
    const nextPlans = sortPlans(plans.map((item) => item.id === id ? { ...item, completed: !item.completed } : item))
    savePlans(nextPlans)
    setPlans(nextPlans)
  }

  function deletePlan(id: string) {
    const nextPlans = plans.filter((item) => item.id !== id)
    savePlans(nextPlans)
    setPlans(nextPlans)
    if (editingPlanId === id) {
      setEditingPlanId(null)
      setPlanDraft({ title: '', date: '', note: '' })
    }
  }

  function planDateLabel(date: string) {
    if (!date) return '未设日期'
    const distance = calendarDistance(date)
    return distance === '就是今天' ? '今天' : distance.startsWith('还有') ? distance : `${formatCalendarDate(date)} · ${distance}`
  }

  async function downloadBackup() {
    setBackupBusy(true)
    setBackupMessage('')
    try {
      const backup = await createLocalBackup()
      const blob = new Blob([JSON.stringify(backup)], { type: 'application/json' })
      const url = URL.createObjectURL(blob)
      const link = document.createElement('a')
      link.href = url
      link.download = `only-us-backup-${localDateString(new Date())}.json`
      link.click()
      URL.revokeObjectURL(url)
      setBackupMessage('备份文件已生成，请妥善保存在自己的设备中。')
    } catch {
      setBackupMessage('备份暂时没有完成，请稍后重试。')
    } finally {
      setBackupBusy(false)
    }
  }

  async function importBackup(file?: File) {
    if (!file) return
    setBackupMessage('')
    try {
      const backup: unknown = JSON.parse(await file.text())
      if (!window.confirm('恢复备份会替换这台设备上的首页资料、记录和照片。建议先导出当前内容。继续恢复吗？')) return
      setBackupBusy(true)
      await restoreLocalBackup(backup)
      window.location.reload()
    } catch (error) {
      setBackupMessage(error instanceof Error ? error.message : '无法读取这份备份文件。')
      setBackupBusy(false)
    }
  }

  if (!authReady) return <main className="unlock-shell"><div className="unlock-card"><p className="unlock-copy">正在连接 Only Us…</p></div></main>

  if (!unlocked) {
    return (
      <main className="unlock-shell">
        <div className="unlock-orb unlock-orb--one" />
        <div className="unlock-orb unlock-orb--two" />
        <section className="unlock-card" aria-label="私密空间入口">
          <div className="unlock-card__art">
            <span className="petal petal--1" /><span className="petal petal--2" />
            <span className="petal petal--3" /><span className="petal petal--4" />
            <div className="unlock-card__monogram">{profile.nameOne.slice(0, 1)}<span>·</span>{profile.nameTwo.slice(0, 1)}</div>
            <p>A ROOM FOR THE UNREHEARSED</p>
          </div>
          <div className="unlock-card__form">
            <span className="pill"><LockKeyhole size={13} /> 仅限二人</span>
            <p className="eyebrow">AN EDITED LIFE, TOGETHER</p>
            <h1>把日常，留在这里。<br /><em>只给我们。</em></h1>
            <p className="unlock-copy">记录已经发生的，<br />也为尚未抵达的留白。</p>
            <form onSubmit={unlock}>
              <label htmlFor="entry-password">输入访问口令</label>
              <div className={`password-field${passwordError ? ' password-field--error' : ''}`}>
                <LockKeyhole size={16} />
                <input id="entry-password" type="password" value={password} onChange={(event) => setPassword(event.target.value)} placeholder="在此输入" autoComplete="current-password" />
                <button type="submit" aria-label="进入私密空间"><ArrowRight size={17} /></button>
              </div>
              <p className={`form-note${passwordError ? ' form-note--error' : ''}`}>{passwordError || (authConfigured ? '仅供两位成员访问。' : '请先在 Mac 上完成访问口令设置。')}</p>
            </form>
          </div>
        </section>
        <div className="unlock-footer"><Heart size={11} /> {profile.nameOne} & {profile.nameTwo} / PRIVATE ARCHIVE</div>
      </main>
    )
  }

  return (
    <main className="home-shell">
      <nav className="nav">
        <a className="brand" href="#top" aria-label="Only Us 首页">O<span>nly</span> <i>Us</i><b>®</b></a>
        <div className="nav__links"><a href="#story">日常档案</a><a href="#memories">记忆索引</a><a href="#next">近期标记</a></div>
        <div className="nav__actions"><button aria-label="退出私密空间" title="退出私密空间" onClick={() => { void logout() }}><LockKeyhole size={14} /></button><div className="identity"><span /> 仅限二人</div></div>
      </nav>

      <section className="hero" id="top">
        <div className="hero__copy">
          <div className="chapter"><i /> OUR LITTLE UNIVERSE</div>
          <p className="hero__kicker">{profile.nameOne} & {profile.nameTwo} · EST. {profile.relationshipDate.slice(0, 4)}</p>
          <h1>{profile.nameOne}<span>&</span>{profile.nameTwo}</h1>
          <p className="hero__quote">{profile.heroQuote}</p>
          <div className="hero__actions"><a className="primary-button" href="#story">查看日常档案 <ArrowRight size={14} /></a><button className="round-button" onClick={openEditor} aria-label="编辑首页资料" title="编辑首页资料"><Pencil size={16} /></button></div>
        </div>
        <div className="hero__visual" aria-label="两人的纪念照片">
          <div className="photo-frame photo-frame--back"><span>notes from the ordinary</span></div>
          <div className="photo-frame photo-frame--main">
            <div className={`abstract-photo${heroImage ? ' abstract-photo--custom' : ''}`} style={heroImage ? { backgroundImage: `url(${heroImage})` } : undefined}>
              {!heroImage && <><span className="abstract-photo__sun" /><span className="abstract-photo__hill abstract-photo__hill--one" /><span className="abstract-photo__hill abstract-photo__hill--two" /><span className="abstract-photo__person abstract-photo__person--one" /><span className="abstract-photo__person abstract-photo__person--two" /></>}
            </div>
            <div className="photo-caption"><span>♡</span><p>{profile.heroCaption}</p></div>
          </div>
          <div className="stamp">NO NEED<br />TO RUSH<small>✦</small></div>
          <div className="flower-mark"><Sparkles size={25} /></div>
        </div>
        <div className="hero__counter"><p>共同计时</p><div><strong>{togetherDays.toLocaleString()}</strong><span>天</span></div><small><Heart size={11} fill="currentColor" /> 共同生活的天数</small></div>
      </section>

      <div className="ticker"><span>IN OUR OWN TIME</span><i>✦</i><span>日常，持续发生</span><i>✦</i><span>STILL, IN THE DETAILS</span><i>✦</i><span>逐渐形成的我们</span></div>

      <section className="story-preview" id="story">
        <div className="section-heading"><div><span className="eyebrow">A LIFE IN PARALLEL</span><h2>把生活调成我们的频率</h2></div><p>日历、照片、未寄出的信。<br />各有其处，也彼此相连。</p></div>
        <div className="feature-grid" id="memories">{features.map(({ icon: Icon, title, copy, accent }) => { const isCalendar = title === '共同日历'; const isLetters = title === '心情信箱'; const isAlbum = title === '我们的相册'; const isPlans = title === '小小约定'; const isActive = isCalendar || isLetters || isAlbum || isPlans; const open = isCalendar ? openCalendar : isLetters ? openLetters : isAlbum ? openAlbum : openPlans; return <article className={`feature-card${isActive ? ' feature-card--interactive' : ''}`} key={title} style={{ '--accent': accent } as React.CSSProperties} onClick={isActive ? open : undefined} onKeyDown={isActive ? (event) => { if (event.key === 'Enter' || event.key === ' ') open() } : undefined} role={isActive ? 'button' : undefined} tabIndex={isActive ? 0 : undefined}><div className="feature-card__icon"><Icon size={20} /></div><p className="eyebrow">A SHARED SPACE</p><h3>{title}</h3><p>{copy}</p><span className="text-link">{isCalendar ? '打开日历' : isLetters ? '打开信箱' : isAlbum ? '打开相册' : '打开清单'} <ChevronRight size={13} /></span></article> })}</div>
      </section>

      <section className="next-memory" id="next">
        <div className="next-memory__art"><Sparkles size={16} /><span>二人</span><Heart size={19} /></div>
        <div><p className="eyebrow">NEXT MARKED DATE</p><h2>下一枚日期</h2><p>有些日期，值得提前空出来。</p></div>
        <div className="countdown"><strong>{countdown}</strong><span>天后</span></div>
      </section>

      <footer><div><span>Only Us</span><p>日常由我们共同编辑</p></div><div className="footer-actions"><button onClick={() => { setBackupMessage(''); setBackupOpen(true) }}><Download size={13} /> 本地备份</button><button onClick={openEditor}><Pencil size={13} /> 编辑首页信息</button></div></footer>

      {backupOpen && <div className="editor-backdrop" onMouseDown={(event) => { if (event.target === event.currentTarget && !backupBusy) setBackupOpen(false) }}>
        <section className="editor-panel backup-panel" role="dialog" aria-modal="true" aria-labelledby="backup-title">
          <header className="editor-panel__header"><div><span className="eyebrow">LOCAL ARCHIVE · PRIVATE BY DESIGN</span><h2 id="backup-title">本地备份</h2></div><button className="editor-close" onClick={() => setBackupOpen(false)} aria-label="关闭本地备份"><X size={18} /></button></header>
          <p className="backup-copy">将首页资料、日历、信箱、相册与约定保存为一份文件。照片也会包含在内，文件只保存在你选择的位置。</p>
          <div className="backup-actions"><button className="editor-save" type="button" disabled={backupBusy} onClick={() => { void downloadBackup() }}><Download size={15} />{backupBusy ? '正在准备…' : '导出备份'}</button><label className={`backup-import${backupBusy ? ' is-disabled' : ''}`}><Upload size={15} />选择备份恢复<input type="file" accept="application/json,.json" disabled={backupBusy} onChange={(event) => { void importBackup(event.currentTarget.files?.[0]); event.currentTarget.value = '' }} /></label></div>
          <p className={`backup-message${backupMessage ? ' is-visible' : ''}`} aria-live="polite">{backupMessage || '备份可能包含私密文字与照片，请勿放在他人可访问的位置。'}</p>
        </section>
      </div>}

      {calendarOpen && <div className="editor-backdrop" onMouseDown={(event) => { if (event.target === event.currentTarget) closeCalendar() }}>
        <section className="calendar-panel" role="dialog" aria-modal="true" aria-labelledby="calendar-title">
          <header className="editor-panel__header"><div><span className="eyebrow">SHARED CALENDAR · LOCAL EDITION</span><h2 id="calendar-title">共同日历</h2></div><button className="editor-close" onClick={closeCalendar} aria-label="关闭共同日历"><X size={18} /></button></header>
          <form className="calendar-form" onSubmit={saveCalendarItem}>
            <div className="calendar-form__fields"><label>日期标题<input required maxLength={30} value={calendarDraft.title} onChange={(event) => setCalendarDraft({ ...calendarDraft, title: event.target.value })} placeholder="例如：第一次旅行" /></label><label>日期<input required type="date" value={calendarDraft.date} onChange={(event) => setCalendarDraft({ ...calendarDraft, date: event.target.value })} /></label></div>
            <label>备注<span className="optional-label">可选</span><input maxLength={80} value={calendarDraft.note} onChange={(event) => setCalendarDraft({ ...calendarDraft, note: event.target.value })} placeholder="给这一天留一句注释" /></label>
            <div className="calendar-form__actions"><button type="button" className="calendar-cancel" onClick={() => { setEditingCalendarId(null); setCalendarDraft({ title: '', date: '', note: '' }) }}>{editingCalendarId ? '取消编辑' : '清空'}</button><button className="editor-save" type="submit">{editingCalendarId ? <><Check size={15} /> 更新日期</> : <><Plus size={15} /> 添加日期</>}</button></div>
          </form>
          <div className="calendar-list" aria-live="polite">{calendarItems.length === 0 ? <div className="calendar-empty"><CalendarDays size={24} /><strong>还没有日期</strong><span>把想记住的那一天，先放在这里。</span></div> : calendarItems.map((item) => <article className="calendar-item" key={item.id}><div className="calendar-item__date"><strong>{new Date(`${item.date}T00:00:00`).getDate()}</strong><span>{new Intl.DateTimeFormat('zh-CN', { month: 'short' }).format(new Date(`${item.date}T00:00:00`))}</span></div><div className="calendar-item__body"><div className="calendar-item__title"><h3>{item.title}</h3><span>{calendarDistance(item.date)}</span></div><p>{formatCalendarDate(item.date)}{item.note ? ` · ${item.note}` : ''}</p></div><div className="calendar-item__actions"><button type="button" onClick={() => editCalendarItem(item)} aria-label={`编辑${item.title}`} title="编辑"><Pencil size={14} /></button><button type="button" onClick={() => deleteCalendarItem(item.id)} aria-label={`删除${item.title}`} title="删除"><Trash2 size={14} /></button></div></article>)}</div>
        </section>
      </div>}

      {lettersOpen && <div className="editor-backdrop" onMouseDown={(event) => { if (event.target === event.currentTarget) closeLetters() }}>
        <section className="letters-panel" role="dialog" aria-modal="true" aria-labelledby="letters-title">
          <header className="editor-panel__header"><div><span className="eyebrow">PRIVATE NOTES · LOCAL EDITION</span><h2 id="letters-title">心情信箱</h2></div><button className="editor-close" onClick={closeLetters} aria-label="关闭心情信箱"><X size={18} /></button></header>
          <form className="letter-form" onSubmit={saveLetter}>
            <div className="letter-form__top"><label>记录日期<input required type="date" value={letterDraft.date} onChange={(event) => setLetterDraft({ ...letterDraft, date: event.target.value })} /></label><div className="mood-field"><span>此刻状态</span><div className="mood-options" role="group" aria-label="选择此刻状态">{moods.map((mood) => <button type="button" key={mood} className={letterDraft.mood === mood ? 'is-selected' : ''} aria-pressed={letterDraft.mood === mood} onClick={() => setLetterDraft({ ...letterDraft, mood })}>{mood}</button>)}</div></div></div>
            <label className="letter-body-label">写下一段话<textarea required maxLength={1000} rows={4} value={letterDraft.body} onChange={(event) => setLetterDraft({ ...letterDraft, body: event.target.value })} placeholder="可以是一件小事，也可以只是此刻的想法。" /></label>
            <div className="letter-form__actions"><span>{letterDraft.body.length} / 1000</span><button className="editor-save" type="submit">{editingLetterId ? <><Check size={15} /> 保存修改</> : <><Plus size={15} /> 收进信箱</>}</button></div>
          </form>
          <div className="letter-list" aria-live="polite">{letters.length === 0 ? <div className="calendar-empty"><Mail size={24} /><strong>信箱暂时空着</strong><span>写下此刻的想法，它会留在这台设备里。</span></div> : letters.map((entry) => <article className="letter-entry" key={entry.id}><div className="letter-entry__meta"><span>{formatLetterDate(entry.date)}</span><span className="letter-entry__mood">{entry.mood}</span></div><p>{entry.body}</p><div className="letter-entry__actions"><button type="button" onClick={() => editLetter(entry)} aria-label="编辑这条记录" title="编辑"><Pencil size={14} /></button><button type="button" onClick={() => deleteLetter(entry.id)} aria-label="删除这条记录" title="删除"><Trash2 size={14} /></button></div></article>)}</div>
        </section>
      </div>}

      {albumOpen && <div className="editor-backdrop" onMouseDown={(event) => { if (event.target === event.currentTarget) closeAlbum() }}>
        <section className="album-panel" role="dialog" aria-modal="true" aria-labelledby="album-title">
          <header className="editor-panel__header"><div><span className="eyebrow">VISUAL ARCHIVE · LOCAL EDITION</span><h2 id="album-title">我们的相册</h2></div><button className="editor-close" onClick={closeAlbum} aria-label="关闭我们的相册"><X size={18} /></button></header>
          <form className="album-form" onSubmit={saveAlbumEntry}>
            <div className="album-form__top"><label>记录日期<input required type="date" value={albumDraft.date} onChange={(event) => setAlbumDraft({ ...albumDraft, date: event.target.value })} /></label><label className="album-file-picker"><Image size={15} />{albumFile ? albumFile.name : editingAlbumId ? '替换照片（可选）' : '选择照片'}<input type="file" accept="image/*" required={!editingAlbumId} onChange={(event) => setAlbumFile(event.target.files?.[0] ?? null)} /></label></div>
            <label>照片说明<span className="optional-label">可选</span><input maxLength={80} value={albumDraft.caption} onChange={(event) => setAlbumDraft({ ...albumDraft, caption: event.target.value })} placeholder="给这张照片留一句旁白" /></label>
            <div className="album-form__actions"><button type="button" className="calendar-cancel" onClick={() => { setEditingAlbumId(null); setAlbumFile(null); setAlbumDraft({ date: localDateString(new Date()), caption: '' }) }}>{editingAlbumId ? '取消编辑' : '清空'}</button><button className="editor-save" type="submit" disabled={albumBusy}>{editingAlbumId ? <><Check size={15} /> 更新照片</> : <><Plus size={15} /> 收进相册</>}</button></div>
          </form>
          <div className="album-grid" aria-live="polite">{albumItems.length === 0 ? <div className="calendar-empty"><ImagePlus size={24} /><strong>相册还没有内容</strong><span>从一张照片开始，保留当时的光线。</span></div> : albumItems.map((entry) => <article className="album-entry" key={entry.id}>{albumUrls[entry.id] ? <img src={albumUrls[entry.id]} alt={entry.caption || '相册照片'} /> : <div className="album-entry__missing"><ImagePlus size={20} /><span>照片载入中</span></div>}<div className="album-entry__info"><div><span>{formatLetterDate(entry.date)}</span><div className="album-entry__actions"><button type="button" onClick={() => editAlbumEntry(entry)} aria-label="编辑这张照片" title="编辑"><Pencil size={14} /></button><button type="button" onClick={() => { void deleteAlbumEntry(entry.id) }} aria-label="删除这张照片" title="删除"><Trash2 size={14} /></button></div></div><p>{entry.caption || '未添加说明'}</p></div></article>)}</div>
        </section>
      </div>}

      {plansOpen && <div className="editor-backdrop" onMouseDown={(event) => { if (event.target === event.currentTarget) closePlans() }}>
        <section className="plans-panel" role="dialog" aria-modal="true" aria-labelledby="plans-title">
          <header className="editor-panel__header"><div><span className="eyebrow">SHARED PLANS · LOCAL EDITION</span><h2 id="plans-title">小小约定</h2></div><button className="editor-close" onClick={closePlans} aria-label="关闭小小约定"><X size={18} /></button></header>
          <form className="plans-form" onSubmit={savePlan}>
            <label>想一起做的事<input required maxLength={50} value={planDraft.title} onChange={(event) => setPlanDraft({ ...planDraft, title: event.target.value })} placeholder="例如：找一家新的早午餐店" /></label>
            <div className="plans-form__row"><label>计划日期<span className="optional-label">可选</span><input type="date" value={planDraft.date} onChange={(event) => setPlanDraft({ ...planDraft, date: event.target.value })} /></label><label>备注<span className="optional-label">可选</span><input maxLength={80} value={planDraft.note} onChange={(event) => setPlanDraft({ ...planDraft, note: event.target.value })} placeholder="补充一点细节" /></label></div>
            <div className="calendar-form__actions"><button type="button" className="calendar-cancel" onClick={() => { setEditingPlanId(null); setPlanDraft({ title: '', date: '', note: '' }) }}>{editingPlanId ? '取消编辑' : '清空'}</button><button className="editor-save" type="submit">{editingPlanId ? <><Check size={15} /> 保存修改</> : <><Plus size={15} /> 添加约定</>}</button></div>
          </form>
          <div className="plans-list" aria-live="polite">{plans.length === 0 ? <div className="calendar-empty"><Sparkles size={24} /><strong>清单暂时空着</strong><span>把想一起完成的事，先记下来。</span></div> : plans.map((entry) => <article className={`plan-item${entry.completed ? ' plan-item--done' : ''}`} key={entry.id}><button className="plan-check" type="button" onClick={() => togglePlan(entry.id)} aria-label={entry.completed ? '标记为未完成' : '标记为已完成'} title={entry.completed ? '标记为未完成' : '完成'}>{entry.completed ? <CheckCircle2 size={20} /> : <span />}</button><div className="plan-item__body"><div className="plan-item__heading"><h3>{entry.title}</h3><span>{entry.completed ? '已完成' : planDateLabel(entry.date)}</span></div>{entry.note && <p>{entry.note}</p>}</div><div className="plan-item__actions"><button type="button" onClick={() => editPlan(entry)} aria-label={`编辑${entry.title}`} title="编辑"><Pencil size={14} /></button><button type="button" onClick={() => deletePlan(entry.id)} aria-label={`删除${entry.title}`} title="删除"><Trash2 size={14} /></button></div></article>)}</div>
        </section>
      </div>}

      {editing && <div className="editor-backdrop" onMouseDown={(event) => { if (event.target === event.currentTarget) setEditing(false) }}>
        <section className="editor-panel" role="dialog" aria-modal="true" aria-labelledby="editor-title">
          <header className="editor-panel__header"><div><span className="eyebrow">ONLY US · LOCAL EDITION</span><h2 id="editor-title">首页信息</h2></div><button className="editor-close" onClick={() => setEditing(false)} aria-label="关闭编辑窗口"><X size={18} /></button></header>
          <form onSubmit={save}>
            <div className="editor-fields editor-fields--names">
              <label>显示名称<input required maxLength={18} value={draft.nameOne} onChange={(e) => setDraft({ ...draft, nameOne: e.target.value })} /></label>
              <label>显示名称<input required maxLength={18} value={draft.nameTwo} onChange={(e) => setDraft({ ...draft, nameTwo: e.target.value })} /></label>
            </div>
            <div className="editor-fields editor-fields--dates">
              <label>共同起点<input required type="date" value={draft.relationshipDate} onChange={(e) => setDraft({ ...draft, relationshipDate: e.target.value })} /></label>
              <label>下一枚日期<input required type="date" value={draft.nextAnniversary} onChange={(e) => setDraft({ ...draft, nextAnniversary: e.target.value })} /></label>
            </div>
            <label className="editor-label">首页主句<input maxLength={48} value={draft.heroQuote} onChange={(e) => setDraft({ ...draft, heroQuote: e.target.value })} /></label>
            <label className="editor-label">照片旁白<input maxLength={40} value={draft.heroCaption} onChange={(e) => setDraft({ ...draft, heroCaption: e.target.value })} /></label>
            <div className="editor-photo"><div><strong>主视觉照片</strong><span>{heroImage ? '已在本机保存' : '暂无主视觉'}</span></div><label className="photo-picker"><ImagePlus size={15} />{imageBusy ? '导入中' : '添加照片'}<input type="file" accept="image/*" onChange={(e) => { void chooseImage(e.target.files?.[0]); e.currentTarget.value = '' }} /></label>{heroImage && <button type="button" className="photo-remove" onClick={() => { void clearImage() }}>移除照片</button>}</div>
            <div className="editor-footer"><span className="editor-local"><LockKeyhole size={13} /> 仅限本机保存</span><button className="editor-save" type="submit" disabled={imageBusy}>{saved ? <><Check size={15} /> 已保存</> : '保存信息'}</button></div>
          </form>
        </section>
      </div>}
    </main>
  )
}

export default App
