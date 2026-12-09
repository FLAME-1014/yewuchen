import { agendaFor, dayKey, isoWeekday, monthDays, moveDay, moveMonth, seriesOccurs, setOccurrence, uid, validDay, weekDays } from './life-data'
import type { AgendaItem, LifeData, ReminderRule } from './life-data'
import type { HealthEntry, LocalAppData } from './local-data'
import { createTransfer, healthOverlaps, mergeTransfer, parseHealthSource, parseTransfer, selectTransferCategories, transferSummary } from './life-transfer'
import type { LifeTransfer, TransferCategory } from './life-transfer'

interface LifeHost {
  get(): LocalAppData
  commit(data: LocalAppData): void
  history(day: string): void
  record(kind: HealthEntry['kind']): void
  weekly(): void
}
function el<K extends keyof HTMLElementTagNameMap>(tag: K, value = '', className = ''): HTMLElementTagNameMap[K] {
  const node = document.createElement(tag)
  node.textContent = value
  if (className) node.className = className
  return node
}
function root(id: string): HTMLElement {
  const node = document.getElementById(id)
  if (!node) throw new Error(`页面缺少 ${id}`)
  return node
}
function button(label: string, action: () => void, className = 'secondary-button'): HTMLButtonElement {
  const node = el('button', label, className)
  node.type = 'button'
  node.addEventListener('click', action)
  return node
}
function field<T extends HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement>(label: string, input: T): HTMLLabelElement {
  const node = el('label', '', 'field')
  node.append(el('span', label), input)
  return node
}
function input(type: string, value: string, required = false): HTMLInputElement {
  const node = el('input'); node.type = type; node.value = value; node.required = required
  return node
}
function select(choices: Array<[string, string]>, value: string): HTMLSelectElement {
  const node = el('select')
  for (const [key, label] of choices) node.add(new Option(label, key))
  node.value = value
  return node
}
function download(value: unknown, name: string): void {
  const url = URL.createObjectURL(new Blob([JSON.stringify(value, null, 2)], { type: 'application/json' }))
  const link = el('a'); link.href = url; link.download = name; document.body.append(link); link.click(); link.remove()
  setTimeout(() => URL.revokeObjectURL(url), 0)
}
function average(values: number[]): string { return values.length ? (values.reduce((sum, item) => sum + item, 0) / values.length).toFixed(1) : '未记录' }

export class LifeUI {
  private host: LifeHost
  private day = dayKey()
  private calendarDay = dayKey()
  private calendar: 'week' | 'month' = 'week'
  private agendaEditing: AgendaItem | null | undefined = undefined
  private message = ''
  private exportPreview: LifeTransfer | null = null
  private transferFile: LifeTransfer | null = null
  private healthFile: LifeTransfer | null = null
  private activeNotifications = new Map<string, Notification>()
  private visibleReminders = new Set<string>()
  private permissionReady = false
  private importRevision = 0
  private healthRevision = 0

  constructor(host: LifeHost) {
    this.host = host
    this.renderSettings()
    window.setInterval(() => this.checkReminders(), 15000)
    document.addEventListener('visibilitychange', () => this.checkReminders())
    window.addEventListener('focus', () => this.checkReminders())
    this.checkReminders()
  }
  private change(update: (life: LifeData) => LifeData): boolean {
    try {
      const current = this.host.get()
      this.host.commit({ ...current, life: update(structuredClone(current.life)) })
      this.message = ''; return true
    } catch (error) { this.message = error instanceof Error ? error.message : '保存失败，请重试。'; return false }
  }
  refresh(day = this.day): void {
    this.day = day
    this.renderToday()
    this.renderAgenda()
    this.renderReminderInbox()
  }
  afterRestore(): void {
    this.permissionReady = false
    this.exportPreview = null; this.transferFile = null; this.healthFile = null
    for (const notification of this.activeNotifications.values()) notification.close()
    this.activeNotifications.clear(); this.visibleReminders.clear()
    this.importRevision++; this.healthRevision++
    this.refresh(); this.renderSettings(); this.checkReminders()
  }
  openAgenda(day = this.day): void { this.calendarDay = day; this.renderAgenda() }
  private report(node: HTMLElement, value: string): void { node.textContent = value }

  renderToday(): void {
    const container = root('life-today')
    const heading = el('div', '', 'panel-heading')
    heading.append(el('h2', '这一天的安排与状态'), button('本周安排与月历', () => { this.openAgenda(); this.host.weekly() }))
    const items = agendaFor(this.host.get().life, this.day)
    const list = el('div', '', 'life-agenda-list')
    for (const item of items) list.append(this.agendaRow(item, false))
    if (!items.length) list.append(el('p', '这一天还没有安排，可在本周页面新增计划或习惯。', 'empty-copy'))
    container.replaceChildren(heading, list, this.stateForm())
  }
  private agendaRow(item: AgendaItem, allowEdit = true): HTMLElement {
    const row = el('div', '', `life-agenda-row ${item.status === 'done' ? 'is-done' : ''}`)
    const toggle = button(item.status === 'done' ? '撤销完成' : '完成', () => {
      const changed = this.change((life) => item.seriesId ? setOccurrence(life, item.seriesId, item.day, item.status === 'done' ? 'pending' : 'done') :
        { ...life, plans: life.plans.map((plan) => plan.id === item.id ? { ...plan, done: !plan.done } : plan) })
      if (changed) this.refresh()
      else this.renderAgenda()
    }, 'text-button')
    const description = el('div')
    description.append(el('strong', item.title), el('small', `${item.kind === 'habit' ? '习惯' : item.seriesId ? '重复计划' : '单次计划'} · ${item.status === 'done' ? '已完成' : item.status === 'skipped' ? '本次跳过' : '待办'}`))
    row.append(toggle, description)
    if (item.seriesId) row.append(button(item.status === 'skipped' ? '恢复本次' : '跳过本次', () => {
      this.change((life) => setOccurrence(life, item.seriesId!, item.day, item.status === 'skipped' ? 'pending' : 'skipped'))
      this.refresh()
    }, 'text-button'))
    if (allowEdit) row.append(button('编辑', () => { this.agendaEditing = item; this.renderAgenda() }, 'text-button'))
    return row
  }
  private stateForm(): HTMLFormElement {
    const current = this.host.get().life.states.find((state) => state.day === this.day)
    const form = el('form', '', 'life-state-form')
    const choices: Array<[string, string]> = [['', '未记录'], ['1', '1'], ['2', '2'], ['3', '3'], ['4', '4'], ['5', '5']]
    const mood = select(choices, String(current?.mood ?? ''))
    const energy = select(choices, String(current?.energy ?? ''))
    const note = el('textarea'); note.value = current?.note ?? ''; note.maxLength = 10000
    const fields = el('div', '', 'form-grid')
    fields.append(field('心情（1 低落 — 5 愉快，可选）', mood), field('精力（1 疲惫 — 5 充沛，可选）', energy))
    const status = el('p', '', 'status-line'); status.setAttribute('role', 'status')
    const save = el('button', '保存当天状态', 'primary-button'); save.type = 'submit'
    form.append(el('h3', `${this.day} · 心情、精力与短记`), fields, field('写点什么（可选）', note), status, save)
    if (current) form.append(button('删除当天状态', () => {
      if (!window.confirm('确认删除这一天的心情、精力与短记吗？')) return
      if (this.change((life) => ({ ...life, states: life.states.filter((state) => state.day !== this.day) }))) this.refresh()
      else status.textContent = this.message
    }, 'text-button danger-text'))
    form.addEventListener('submit', (event) => {
      event.preventDefault()
      if (!mood.value && !energy.value && !note.value.trim()) { status.textContent = '请至少填写心情、精力或短记中的一项。'; return }
      if (this.change((life) => ({ ...life, states: [...life.states.filter((state) => state.day !== this.day), {
        day: this.day, mood: mood.value ? Number(mood.value) : null, energy: energy.value ? Number(energy.value) : null, note: note.value,
      }] }))) this.report(status, '当天状态已保存，只留在此浏览器。')
      else this.report(status, this.message)
    })
    return form
  }

  renderAgenda(): void {
    const container = root('life-agenda')
    const nav = el('div', '', 'week-controls')
    nav.append(button('上一段', () => { this.calendarDay = this.calendar === 'week' ? moveDay(this.calendarDay, -7) : moveMonth(this.calendarDay, -1); this.renderAgenda() }),
      el('strong', this.calendar === 'week' ? `${weekDays(this.calendarDay)[0]} — ${weekDays(this.calendarDay)[6]}` : this.calendarDay.slice(0, 7)),
      button('下一段', () => { this.calendarDay = this.calendar === 'week' ? moveDay(this.calendarDay, 7) : moveMonth(this.calendarDay, 1); this.renderAgenda() }))
    const modes = el('div', '', 'inline-actions')
    modes.append(button(this.calendar === 'week' ? '切换月历' : '切换周视图', () => { this.calendar = this.calendar === 'week' ? 'month' : 'week'; this.renderAgenda() }),
      button('回到本周', () => { this.calendarDay = dayKey(); this.calendar = 'week'; this.renderAgenda() }),
      button('新增计划', () => { this.agendaEditing = null; this.renderAgenda() }, 'primary-button'),
      button('新增自定义习惯', () => { this.agendaEditing = { id: '', title: '', day: this.calendarDay, kind: 'habit', status: 'pending' }; this.renderAgenda() }))
    const days = this.calendar === 'week' ? weekDays(this.calendarDay) : monthDays(this.calendarDay)
    const grid = el('div', '', 'life-calendar')
    if (this.calendar === 'month') for (let i = 1; i < isoWeekday(days[0]); i++) grid.append(el('span'))
    for (const day of days) {
      const agenda = agendaFor(this.host.get().life, day)
      const dayButton = button('', () => { this.calendarDay = day; this.renderAgenda() }, `life-calendar-day${day === this.calendarDay ? ' is-selected' : ''}`)
      dayButton.append(el('span', `${'一二三四五六日'[isoWeekday(day) - 1]} · ${Number(day.slice(-2))}`),
        el('small', `${agenda.filter((item) => item.status === 'done').length}/${agenda.length} 完成`))
      dayButton.setAttribute('aria-label', `${day}，${agenda.length} 项安排`); grid.append(dayButton)
    }
    const list = el('div', '', 'life-agenda-list')
    const agenda = agendaFor(this.host.get().life, this.calendarDay)
    list.append(el('h2', `${this.calendarDay} 的安排`))
    for (const item of agenda) list.append(this.agendaRow(item))
    if (!agenda.length) list.append(el('p', '这天没有安排。', 'empty-copy'))
    container.replaceChildren(nav, modes, grid, list,
      button('查看这一天的记录', () => this.host.history(this.calendarDay)), el('p', this.message, 'status-line'))
    if (this.agendaEditing !== undefined) container.append(this.agendaForm(this.agendaEditing))
    const habits = this.host.get().life.series.filter((series) => series.kind === 'habit' && (!series.endDay || series.endDay >= dayKey()))
    const library = el('div', '', 'life-habit-library')
    library.append(el('h3', '管理自定义习惯'))
    for (const habit of habits) library.append(button(`${habit.title} · ${habit.weekdays.map((day) => '一二三四五六日'[day - 1]).join('、')}`, () => {
      this.agendaEditing = { id: habit.id, seriesId: habit.id, title: habit.title, kind: 'habit', day: habit.startDay, status: 'pending' }
      this.renderAgenda()
    }, 'text-button'))
    if (habits.length) container.append(library)
  }
  private agendaForm(item: AgendaItem | null): HTMLFormElement {
    const series = this.host.get().life.series.find((row) => row.id === item?.seriesId)
    const form = el('form', '', 'editor-panel')
    const title = input('text', item?.title ?? '', true); title.maxLength = 500
    const date = input('date', item?.day ?? this.calendarDay, true)
    const end = input('date', series?.endDay ?? '')
    const kind = select([['plan', '计划'], ['habit', '习惯']], item?.kind ?? 'plan')
    const repeat = select([['once', '仅这一次'], ['daily', '每日'], ['weekly', '每周指定星期']], series ? 'weekly' : item?.kind === 'habit' ? 'daily' : 'once')
    const scope = select([['one', '只改这一次（生成单次计划）'], ['series', '修改系列后续安排（保留历史）']], series ? 'series' : 'one')
    const weekdays = el('fieldset', '', 'choice-field'); weekdays.append(el('legend', '每周日期'))
    const dayChecks = Array.from({ length: 7 }, (_, index) => {
      const check = input('checkbox', String(index + 1)); check.checked = series?.weekdays.includes(index + 1) ?? [2, 4].includes(index + 1)
      const label = el('label'); label.append(check, document.createTextNode(`周${'一二三四五六日'[index]}`)); weekdays.append(label)
      return check
    })
    const status = el('p', '', 'status-line'); status.setAttribute('role', 'status')
    const save = el('button', '保存安排', 'primary-button'); save.type = 'submit'
    form.append(el('h2', item?.id ? '编辑安排' : '新增安排'), field('名称', title), field('类型', kind))
    if (series) form.append(field('编辑作用范围', scope), el('p', '系列已有完成或跳过记录时保留原系列历史，新规则从最后一次记录之后生效；只改这一次会跳过原日期并另建单次计划。', 'privacy-note'))
    form.append(field('日期 / 系列开始日', date), field('重复', repeat), weekdays, field('系列结束日（可空）', end), status, save,
      button('取消编辑', () => { this.agendaEditing = undefined; this.renderAgenda() }, 'text-button'))
    const sync = (): void => {
      const once = repeat.value === 'once' || (Boolean(series) && scope.value === 'one')
      weekdays.hidden = once || repeat.value !== 'weekly'; end.disabled = once
    }
    repeat.addEventListener('change', sync); scope.addEventListener('change', sync); sync()
    form.addEventListener('submit', (event) => {
      event.preventDefault()
      if (!form.reportValidity() || !validDay(date.value)) return
      if (series && scope.value === 'series' && repeat.value === 'once') {
        status.textContent = '系列请选择每日或每周；若只改一个日期，请选择「只改这一次」。'; return
      }
      const selected = repeat.value === 'daily' ? [1, 2, 3, 4, 5, 6, 7] : dayChecks.filter((check) => check.checked).map((check) => Number(check.value))
      const once = repeat.value === 'once' || (Boolean(series) && scope.value === 'one')
      if (!once && (!selected.length || (end.value && end.value < date.value))) { status.textContent = '请选星期，并确保结束日不早于开始日。'; return }
      if (kind.value === 'habit' && once && !series) { status.textContent = '习惯请选择每日或每周重复。'; return }
      const priorHistory = series ? this.host.get().life.occurrences.filter((occurrence) => occurrence.seriesId === series.id) : []
      const lastPriorOccurrence = priorHistory.map((occurrence) => occurrence.day).sort().at(-1)
      const effectiveStart = lastPriorOccurrence && date.value <= lastPriorOccurrence ? moveDay(lastPriorOccurrence, 1) : date.value
      if (!once && end.value && end.value < effectiveStart) { status.textContent = `已有完成记录保留到 ${lastPriorOccurrence}，新的系列结束日需晚于该日期。`; return }
      const changed = this.change((life) => {
        if (series && scope.value === 'one') {
          life = setOccurrence(life, series.id, item!.day, 'skipped')
          life.plans.push({ id: uid(), day: date.value, title: title.value.trim(), done: item?.status === 'done' })
        } else if (once) {
          if (series) { life.series = life.series.filter((row) => row.id !== series.id); life.occurrences = life.occurrences.filter((row) => row.seriesId !== series.id) }
          const previous = life.plans.find((row) => row.id === item?.id)
          life.plans = [...life.plans.filter((row) => row.id !== item?.id), { id: previous?.id ?? uid(), day: date.value, title: title.value.trim(), done: previous?.done ?? false }]
        } else {
          const next = { id: series && lastPriorOccurrence ? uid() : series?.id ?? item?.id ?? uid(),
            title: title.value.trim(), kind: kind.value as 'plan' | 'habit',
            startDay: effectiveStart, endDay: end.value, weekdays: selected }
          if (!next.id) next.id = uid()
          life.plans = life.plans.filter((row) => row.id !== item?.id)
          if (series && lastPriorOccurrence) {
            const archive = { ...series, endDay: lastPriorOccurrence }
            life.series = [...life.series.filter((row) => row.id !== series.id), archive, next]
          } else life.series = [...life.series.filter((row) => row.id !== next.id), next]
          life.occurrences = life.occurrences.filter((row) => row.seriesId !== next.id || seriesOccurs(next, row.day))
        }
        return life
      })
      if (changed) { this.calendarDay = date.value; this.agendaEditing = undefined; this.refresh() }
      else status.textContent = this.message
    })
    if (item?.id) form.append(button(series ? '删除整个系列与完成记录' : '删除这条计划', () => {
      if (!window.confirm(series ? '确认删除整个系列及其完成记录？' : '确认删除这条计划？')) return
      if (this.change((life) => ({ ...life, plans: life.plans.filter((row) => row.id !== item.id),
        series: life.series.filter((row) => row.id !== item.seriesId), occurrences: life.occurrences.filter((row) => row.seriesId !== item.seriesId) }))) {
        this.agendaEditing = undefined; this.refresh()
      } else status.textContent = this.message
    }, 'text-button danger-text'))
    return form
  }

  review(days: string[]): void {
    const data = this.host.get()
    const states = data.life.states.filter((state) => days.includes(state.day))
    const agenda = days.flatMap((day) => agendaFor(data.life, day))
    const entries = data.entries.filter((entry) => days.includes(entry.day))
    const sleep = entries.filter((entry) => entry.kind === 'sleep')
    const totals = el('dl', '', 'life-review-values')
    const pairs = [
      ['状态记录天数', `${states.length} 天`], ['心情平均', average(states.flatMap((state) => state.mood === null ? [] : [state.mood]))],
      ['精力平均', average(states.flatMap((state) => state.energy === null ? [] : [state.energy]))],
      ['计划完成', `${agenda.filter((item) => item.kind === 'plan' && item.status === 'done').length} / ${agenda.filter((item) => item.kind === 'plan').length} 项`],
      ['习惯打卡', `${agenda.filter((item) => item.kind === 'habit' && item.status === 'done').length} / ${agenda.filter((item) => item.kind === 'habit').length} 次`],
      ['健康记录天数', `${new Set(entries.map((entry) => entry.day)).size} 天`],
      ['已记睡眠日平均', sleep.length ? `${Math.round(sleep.reduce((sum, entry) => sum + entry.amount, 0) / sleep.length)} 分钟（${sleep.length} 天）` : '未记录'],
    ]
    for (const [label, value] of pairs) { const group = el('div'); group.append(el('dt', label), el('dd', value)); totals.append(group) }
    root('life-review').replaceChildren(el('h2', '这段时间的生活记录'), totals)
  }

  private healthDecisionControls(
    file: LifeTransfer,
    replacements: Map<string, string>,
    skipped: Set<string>,
    changed: () => void,
  ): HTMLElement {
    const panel = el('fieldset', '', 'choice-field health-import-decisions')
    panel.append(el('legend', '同日记录处理（显示受影响的本机记录）'))
    const local = this.host.get()
    for (const { incoming, existing } of healthOverlaps(local, file)) {
      const selectDecision = select([], '')
      selectDecision.add(new Option('仅保留本机记录，跳过来源记录', 'skip'))
      if (incoming.kind === 'workout') selectDecision.add(new Option('另存来源运动，保留手记', 'keep'))
      for (const row of existing) {
        const description = row.kind === 'sleep' ? `${row.start}–${row.end} · ${row.amount} 分钟` : `${row.label} · ${row.amount} 分钟`
        selectDecision.add(new Option(`只替换 ${row.id}（${description}）`, `replace:${row.id}`))
      }
      const savedReplacement = replacements.get(incoming.id)
      const selectedValue = skipped.has(incoming.id) ? 'skip' : savedReplacement ? `replace:${savedReplacement}` : incoming.kind === 'sleep' ? 'skip' : 'keep'
      selectDecision.value = Array.from(selectDecision.options).some((option) => option.value === selectedValue) ? selectedValue : (incoming.kind === 'sleep' ? 'skip' : 'keep')
      selectDecision.addEventListener('change', () => {
        replacements.delete(incoming.id); skipped.delete(incoming.id)
        if (selectDecision.value === 'skip') skipped.add(incoming.id)
        else if (selectDecision.value.startsWith('replace:')) replacements.set(incoming.id, selectDecision.value.slice('replace:'.length))
        changed()
      })
      const description = incoming.kind === 'sleep' ? `${incoming.start}–${incoming.end} · ${incoming.amount} 分钟` : `${incoming.label} · ${incoming.amount} 分钟`
      const label = el('label', '', 'field')
      label.append(el('span', `${incoming.day} · 来源 ${description}；本机 ${existing.length} 条`), selectDecision)
      panel.append(label)
    }
    panel.hidden = panel.children.length === 1
    return panel
  }

  renderSettings(): void {
    this.renderReminderSettings()
    this.renderTransferSettings()
    this.renderHealthSettings()
  }
  private renderReminderSettings(): void {
    const container = root('life-reminder-settings')
    const permission = el('p', '', 'privacy-note')
    const supported = 'Notification' in window
    const permissionState: NotificationPermission | 'unsupported' = supported ? Notification.permission : 'unsupported'
    permission.textContent = permissionState === 'unsupported' ? '此浏览器不支持浏览器通知，页内提醒仍可用。' :
      permissionState === 'denied' ? '浏览器通知权限已拒绝；如需开启，请在浏览器站点设置中允许。页内提醒仍可用。' :
        permissionState === 'granted' ? `浏览器通知权限已允许；本页系统通知${this.permissionReady ? '已开启' : '当前关闭'}，页内提醒继续生效。` :
          '浏览器通知权限尚未请求；启用后浏览器会询问。页内提醒仍可用。'
    permission.setAttribute('role', 'status')
    const list = el('div', '', 'reminder-settings-list')
    for (const rule of this.host.get().life.reminders) {
      const row = el('div', '', 'reminder-settings-row')
      const edit = button('', () => this.reminderForm(rule), 'reminder-edit-trigger')
      edit.setAttribute('aria-label', `编辑${this.reminderLabel(rule)}提醒时间与重复`)
      const copy = el('span', '', 'reminder-edit-copy')
      copy.append(el('strong', this.reminderLabel(rule)), el('small', `${rule.time} · ${rule.weekdays.map((day) => `周${'一二三四五六日'[day - 1]}`).join('、')} · ${rule.enabled ? '已启用' : '已暂停'}`))
      edit.append(copy, el('span', '›', 'reminder-row-chevron'))
      const toggle = button('', () => {
        this.closeRuleNotifications(rule.id)
        const changed = this.change((life) => ({ ...life,
          reminders: life.reminders.map((item) => item.id === rule.id ? { ...item, enabled: !item.enabled, revision: uid() } : item),
          reminderResponses: life.reminderResponses.filter((response) => response.ruleId !== rule.id),
        }))
        if (changed) { this.renderReminderSettings(); this.checkReminders() }
        else this.renderReminderSettings()
      }, 'reminder-switch')
      toggle.setAttribute('role', 'switch')
      toggle.setAttribute('aria-checked', String(rule.enabled))
      toggle.setAttribute('aria-label', `${this.reminderLabel(rule)}提醒`)
      toggle.append(el('span', '', `reminder-switch-track${rule.enabled ? ' is-on' : ''}`))
      row.append(edit, toggle)
      list.append(row)
    }
    const permissionAction = button(
      permissionState === 'unsupported' ? '浏览器不支持' : permissionState === 'denied' ? '浏览器已拒绝' :
        permissionState === 'granted' && this.permissionReady ? '关闭系统通知' :
          permissionState === 'granted' ? '启用已授权通知' : '启用浏览器通知',
      () => {
        if (!supported || permissionState === 'denied') return
        if (this.permissionReady && permissionState === 'granted') {
          this.permissionReady = false
          for (const notification of this.activeNotifications.values()) notification.close()
          this.activeNotifications.clear()
          this.renderReminderSettings()
          return
        }
        void Notification.requestPermission().then((result) => {
          this.permissionReady = result === 'granted'
          this.visibleReminders.clear(); this.renderReminderSettings(); this.checkReminders()
        }).catch(() => { this.permissionReady = false; this.renderReminderSettings() })
      }, 'secondary-button')
    permissionAction.disabled = !supported || permissionState === 'denied'
    permissionAction.setAttribute('aria-pressed', String(this.permissionReady && permissionState === 'granted'))
    const editor = el('div'); editor.id = 'life-reminder-editor'
    container.replaceChildren(el('h2', '提醒时间与频率'),
      el('p', '点每条提醒编辑时间与重复；独立开关只暂停这一条。页面关闭、浏览器暂停或设备休眠时不能保证送达，重新打开只补今天未处理的提醒。稍后为 10 分钟。', 'privacy-note'),
      permission, permissionAction, list, button('新增提醒', () => this.reminderForm(), 'primary-button'), editor, el('p', this.message, 'status-line'))
  }
  private reminderForm(rule?: ReminderRule): void {
    const form = el('form', '', 'settings-panel reminder-editor')
    const kind = select([['water', '喝水'], ['workout', '活动'], ['sleep', '准备睡觉']], rule?.kind ?? 'water')
    const time = input('time', rule?.time ?? '09:00', true)
    const days = el('fieldset', '', 'choice-field'); days.append(el('legend', '重复日'))
    const checks = Array.from({ length: 7 }, (_, index) => {
      const check = input('checkbox', String(index + 1)); check.checked = rule?.weekdays.includes(index + 1) ?? true
      const label = el('label'); label.append(check, document.createTextNode(`周${'一二三四五六日'[index]}`)); days.append(label); return check
    })
    const status = el('p', '', 'status-line'); status.setAttribute('role', 'status')
    const save = el('button', '保存提醒', 'primary-button'); save.type = 'submit'
    form.append(el('h3', rule ? `编辑${this.reminderLabel(rule)}提醒` : '新增提醒'), field('提醒内容', kind), field('当地时间', time), days, status, save,
      button('取消', () => root('life-reminder-editor').replaceChildren(), 'text-button'))
    if (rule) form.append(button('删除这条提醒', () => {
      if (!window.confirm(`确认删除${this.reminderLabel(rule)}提醒吗？`)) return
      this.closeRuleNotifications(rule.id)
      if (this.change((life) => ({ ...life,
        reminders: life.reminders.filter((item) => item.id !== rule.id),
        reminderResponses: life.reminderResponses.filter((response) => response.ruleId !== rule.id),
      }))) { this.message = '提醒已删除。'; this.renderReminderSettings(); this.checkReminders() }
      else status.textContent = this.message
    }, 'text-button danger-text'))
    form.addEventListener('submit', (event) => {
      event.preventDefault(); if (!form.reportValidity()) return
      const weekdays = checks.filter((check) => check.checked).map((check) => Number(check.value))
      if (!weekdays.length) { status.textContent = '请至少选择一天。'; return }
      const next: ReminderRule = { id: rule?.id ?? uid(), kind: kind.value as ReminderRule['kind'], time: time.value, weekdays, enabled: rule?.enabled ?? true, revision: uid() }
      if (this.change((life) => ({ ...life, reminders: [...life.reminders.filter((item) => item.id !== next.id), next],
        reminderResponses: life.reminderResponses.filter((response) => response.ruleId !== next.id) }))) {
        this.closeRuleNotifications(next.id); this.message = '提醒已保存。'; this.renderReminderSettings(); this.checkReminders()
      } else status.textContent = this.message
    })
    root('life-reminder-editor').replaceChildren(form)
    kind.focus()
  }
  private reminderLabel(rule: ReminderRule): string { return rule.kind === 'water' ? '喝水' : rule.kind === 'workout' ? '活动一下' : '准备睡觉' }
  private closeRuleNotifications(id: string): void {
    for (const [key, notification] of this.activeNotifications) if (key.startsWith(`${id}:`)) { notification.close(); this.activeNotifications.delete(key) }
  }
  private dueReminders(): Array<{ rule: ReminderRule; key: string }> {
    const now = new Date(); const day = dayKey(now)
    const life = this.host.get().life
    return life.reminders.flatMap((rule) => {
      if (!rule.enabled || !rule.weekdays.includes(isoWeekday(day))) return []
      const key = `${rule.id}:${rule.revision}:${day}`
      const response = life.reminderResponses.find((row) => row.key === key)
      const dueAt = response?.status === 'snoozed' ? response.dueAt : new Date(`${day}T${rule.time}:00`).getTime()
      return (!response || response.status === 'snoozed') && now.getTime() >= dueAt ? [{ rule, key }] : []
    })
  }
  private checkReminders(): void {
    const due = this.dueReminders()
    for (const [key, notification] of this.activeNotifications) {
      if (!due.some((item) => item.key === key)) { notification.close(); this.activeNotifications.delete(key) }
    }
    if (this.visibleReminders.size > 1000) this.visibleReminders = new Set(due.map((item) => item.key))
    for (const item of due) {
      if (!this.visibleReminders.has(item.key)) {
        this.visibleReminders.add(item.key)
        if (this.permissionReady && 'Notification' in window && Notification.permission === 'granted') {
          try {
            const notification = new Notification(`一人食 · ${this.reminderLabel(item.rule)}`, { body: '打开页面，可稍后、忽略本次或进入记录。', tag: item.key })
            notification.onclick = () => { window.focus(); this.host.history(dayKey()); notification.close() }
            this.activeNotifications.set(item.key, notification)
          } catch { /* Page reminders remain available when the browser refuses notifications. */ }
        }
      }
    }
    this.renderReminderInbox()
  }
  private renderReminderInbox(): void {
    const container = root('life-reminder-inbox')
    const due = this.dueReminders()
    container.hidden = due.length === 0
    container.replaceChildren()
    for (const { rule, key } of due) {
      const row = el('div', '', 'life-reminder-row')
      const respond = (status: 'snoozed' | 'dismissed' | 'opened'): void => {
        if (!this.change((life) => ({ ...life, reminderResponses: [...life.reminderResponses.filter((response) => response.key !== key),
          { key, ruleId: rule.id, day: dayKey(), status, dueAt: Date.now() + 600000 }] }))) return
        this.activeNotifications.get(key)?.close(); this.activeNotifications.delete(key)
        if (status === 'snoozed') this.visibleReminders.delete(key)
        this.renderReminderInbox()
        if (status === 'opened') this.host.record(rule.kind)
      }
      row.append(el('strong', `${this.reminderLabel(rule)} · ${rule.time}`), button('稍后 10 分钟', () => respond('snoozed'), 'text-button'),
        button('忽略本次', () => respond('dismissed'), 'text-button'), button('进入记录', () => respond('opened'), 'primary-button'))
      container.append(row)
    }
  }

  private renderTransferSettings(): void {
    this.importRevision++
    const container = root('life-transfer-settings')
    const choices: Array<[TransferCategory, string]> = [['goals', '每日目标'], ['health', '健康记录（私密）'], ['plans', '单次计划'], ['series', '重复计划与习惯及完成情况'], ['states', '心情、精力与短记（私密）']]
    const categories = el('fieldset', '', 'choice-field'); categories.append(el('legend', '选择导出类别'))
    const checks = choices.map(([key, label]) => { const check = input('checkbox', key); const node = el('label'); node.append(check, document.createTextNode(label)); categories.append(node); return check })
    const receiveCategories = el('fieldset', '', 'choice-field'); receiveCategories.append(el('legend', '选择接收类别'))
    const receiveChecks = choices.map(([key, label]) => {
      const check = input('checkbox', key); const wrapper = el('label'); wrapper.append(check, document.createTextNode(label)); receiveCategories.append(wrapper)
      check.addEventListener('change', () => { if (this.transferFile) showImport() })
      return check
    })
    const status = el('p', '', 'status-line'); status.setAttribute('role', 'status')
    const preview = el('div', '', 'settings-panel')
    const importInput = input('file', ''); importInput.accept = 'application/json,.json'; importInput.setAttribute('aria-label', '选择生活资料迁移 v1 文件')
    let reviewedLocalSnapshot = ''
    let replacementChoices = new Map<string, string>()
    let skippedHealth = new Set<string>()
    const selectedCategories = (): TransferCategory[] => receiveChecks.filter((check) => check.checked).map((check) => check.value as TransferCategory)
    const relevantSnapshot = (local: LocalAppData, file: LifeTransfer): string => JSON.stringify({
      goals: file.data.goals ? local.goals : undefined,
      entries: file.data.health ? local.entries : undefined,
      plans: file.data.plans ? local.life.plans : undefined,
      series: file.data.series ? local.life.series : undefined,
      occurrences: file.data.occurrences ? local.life.occurrences : undefined,
      states: file.data.states ? local.life.states : undefined,
    })
    const showImport = (): void => {
      const original = this.transferFile
      if (!original) return
      for (const [index, [key]] of choices.entries()) {
        const present = key in original.data
        receiveChecks[index].disabled = !present
        if (!present) receiveChecks[index].checked = false
      }
      let file: LifeTransfer
      try { file = selectTransferCategories(original, selectedCategories()) }
      catch (error) { preview.replaceChildren(el('p', error instanceof Error ? error.message : '请选择接收类别。')); return }
      replacementChoices = new Map(); skippedHealth = new Set()
      const overwrite = input('checkbox', '')
      const confirmGoals = el('label', '', 'pending-label'); confirmGoals.append(overwrite, document.createTextNode('单独确认覆盖本机每日目标'))
      confirmGoals.hidden = !file.data.goals
      const resultNode = el('p', '', 'pre-line')
      const decisionsNode = el('div')
      const describe = (): void => {
        const local = this.host.get()
        const result = mergeTransfer(local, file, overwrite.checked, Object.fromEntries(replacementChoices), [...skippedHealth])
        reviewedLocalSnapshot = relevantSnapshot(local, file)
        decisionsNode.replaceChildren(this.healthDecisionControls(file, replacementChoices, skippedHealth, describe))
        resultNode.textContent = `${transferSummary(file)}\n可新增 ${result.added}，重复 ${result.duplicates}，冲突 ${result.conflicts.length}，需留意 ${result.warnings.length}\n${[...result.conflicts, ...result.warnings, ...result.zones].join('\n')}`
      }
      overwrite.addEventListener('change', describe); describe()
      preview.replaceChildren(el('h3', '迁移合并预览'), confirmGoals, decisionsNode, resultNode, button('确认合并所选类别', () => {
        try {
          const local = this.host.get()
          if (relevantSnapshot(local, file) !== reviewedLocalSnapshot) {
            describe(); status.textContent = '本机相关资料在预览后发生变化，摘要已更新，请再次核对并确认。'; return
          }
          const result = mergeTransfer(local, file, overwrite.checked, Object.fromEntries(replacementChoices), [...skippedHealth])
          this.host.commit(result.candidate); this.transferFile = null; preview.replaceChildren(); this.refresh()
          status.textContent = `已合并 ${result.added} 项，跳过重复 ${result.duplicates} 项与冲突 ${result.conflicts.length} 项；需留意 ${result.warnings.length} 项。`
        }
        catch (error) { status.textContent = error instanceof Error ? error.message : '合并失败，原资料已保留。' }
      }, 'primary-button'), button('取消迁移', () => { this.transferFile = null; preview.replaceChildren(); status.textContent = '已取消，本机资料没有改变。' }, 'text-button'))
    }
    importInput.addEventListener('change', () => {
      const file = importInput.files?.[0]; if (!file) return
      const revision = ++this.importRevision
      this.transferFile = null; preview.replaceChildren()
      void this.readFile(file).then((content) => {
        if (revision !== this.importRevision) return
        this.transferFile = parseTransfer(content)
        choices.forEach(([key], index) => {
          receiveChecks[index].checked = key in this.transferFile!.data
          receiveChecks[index].disabled = !receiveChecks[index].checked
        })
        showImport()
      })
        .catch((error: unknown) => { if (revision === this.importRevision) status.textContent = error instanceof Error ? error.message : '无法读取迁移文件。' })
        .finally(() => { importInput.value = '' })
    })
    container.replaceChildren(el('h2', '迁移到另一台设备'),
      el('p', '选择需要带走和接收的类别。接收时先预览，再合并；相同内容跳过，冲突保留本机。迁移不含账号、令牌、服务地址、权限、提醒排程或私有照片。', 'privacy-note'), categories,
      button('预览所选导出范围', () => {
        try {
          this.importRevision++; this.transferFile = null
          this.exportPreview = createTransfer(this.host.get(), checks.filter((check) => check.checked).map((check) => check.value as TransferCategory))
          const exported = this.exportPreview
          preview.replaceChildren(el('p', transferSummary(exported)),
            button('确认导出迁移文件', () => { download(exported, '生活资料迁移-v1.json'); status.textContent = '已导出所选类别。' }, 'primary-button'),
            button('取消', () => { this.exportPreview = null; preview.replaceChildren() }, 'text-button'))
        } catch (error) { status.textContent = error instanceof Error ? error.message : '无法导出。' }
      }), field('从其他设备导入迁移文件', importInput), receiveCategories, status, preview)
  }
  private async readFile(file: File): Promise<string> {
    if (file.size <= 0 || file.size > 5 * 1024 * 1024) throw new Error('文件须大于 0 且不超过 5 MiB。')
    return file.text()
  }
  private renderHealthSettings(): void {
    this.healthRevision++
    const container = root('life-health-settings')
    const choice = select([['system-health', '系统健康导出文件'], ['watch-export', '手表导出文件'], ['other', '其他兼容来源文件']], 'system-health')
    const picker = input('file', ''); picker.accept = 'application/json,.json'
    const status = el('p', '', 'status-line'); status.setAttribute('role', 'status')
    const preview = el('div', '', 'settings-panel')
    choice.addEventListener('change', () => { this.healthRevision++; this.healthFile = null; preview.replaceChildren(); picker.value = '' })
    picker.addEventListener('change', () => {
      const file = picker.files?.[0]; if (!file) return
      const revision = ++this.healthRevision
      this.healthFile = null; preview.replaceChildren()
      const sourceChoice = choice.value
      void this.readFile(file).then((content) => {
        if (choice.value !== sourceChoice || revision !== this.healthRevision) return
        const source = parseHealthSource(content, sourceChoice)
        const transfer: LifeTransfer = { kind: 'yewuchen-life-transfer', version: 1, data: { health: source.entries } }
        this.healthFile = transfer
        const replacements = new Map<string, string>()
        const skipped = new Set<string>()
        const details = el('div')
        const decisions = el('div')
        let reviewedEntries = ''
        const renderSummary = (): void => {
          const local = this.host.get()
          const result = mergeTransfer(local, transfer, false, Object.fromEntries(replacements), [...skipped])
          reviewedEntries = JSON.stringify(local.entries)
          const days = source.entries.map((entry) => entry.day).sort()
          details.replaceChildren(el('p', `来源 ${source.source} · ${source.entries.length} 条 · ${days[0] ?? '无日期'} 至 ${days.at(-1) ?? '无日期'}`),
            el('p', `可新增 ${result.added}，重复 ${result.duplicates}，冲突 ${result.conflicts.length}，需留意 ${result.warnings.length}`),
            el('p', [...result.conflicts, ...result.warnings, ...result.zones].join('\n'), 'pre-line'))
          decisions.replaceChildren(this.healthDecisionControls(transfer, replacements, skipped, renderSummary))
        }
        renderSummary()
        preview.replaceChildren(details, decisions, button('确认导入预览中的记录', () => {
          try {
            if (this.healthFile !== transfer) return
            if (JSON.stringify(this.host.get().entries) !== reviewedEntries) {
              renderSummary(); status.textContent = '本机健康记录在预览后发生变化，摘要已更新，请再次核对并确认。'; return
            }
            const result = mergeTransfer(this.host.get(), transfer, false, Object.fromEntries(replacements), [...skipped]); this.host.commit(result.candidate)
            this.healthFile = null; preview.replaceChildren(); this.refresh()
            status.textContent = `已新增 ${result.added} 条，跳过重复 ${result.duplicates} 条与冲突 ${result.conflicts.length} 条；需留意 ${result.warnings.length} 项。`
          } catch (error) { status.textContent = error instanceof Error ? error.message : '写入失败，原资料已保留。' }
        }, 'primary-button'), button('取消导入', () => { this.healthFile = null; preview.replaceChildren(); status.textContent = '已取消，未写入记录。' }, 'text-button'))
        if (!source.entries.length) status.textContent = '来源文件没有可导入的睡眠或运动记录。'
        else status.textContent = '已解析来源记录，请核对冲突与预览后确认。'
      }).catch((error: unknown) => { if (revision === this.healthRevision) status.textContent = error instanceof Error ? error.message : '读取失败。' })
        .finally(() => { picker.value = '' })
    })
    const example = { kind: 'yewuchen-health-source', version: 1, source: 'your-health-export', records: [
      { sourceId: 'stable-record-id', kind: 'workout', day: dayKey(), amount: 30, start: '', end: '', label: '散步' },
    ] }
    container.replaceChildren(el('h2', '健康来源文件'),
      el('p', '本页只读取你选择的兼容 JSON 文件中的睡眠与运动，不连接设备或上传健康资料。去重使用来源＋稳定源记录 ID。', 'privacy-note'),
      field('选择来源类型', choice), field('选择兼容 JSON 文件', picker), button('下载兼容格式示例（示例数据）', () => download(example, '健康来源格式示例.json')),
      status, preview)
  }
}
