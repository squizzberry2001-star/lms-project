'use client';

import { useEffect, useMemo, useRef, useState } from 'react';
import Link from 'next/link';
import { useParams, useSearchParams } from 'next/navigation';
import { QRCodeCanvas } from 'qrcode.react';
import { AppHeader } from '@/components/AppHeader';
import { Field } from '@/components/Field';
import { ImageInput } from '@/components/ImageInput';
import {
  BEHAVIOR_METRICS,
  CREW_LEVELS,
  CrewBehaviorRow,
  CrewSpeedRow,
  FACILITATORS,
  GROUP_MODES,
  GroupRole,
  ProductLine,
  ProductMasterItem,
  ReportData,
  SPEED_CASHIER_METRICS,
  SPEED_PRODUCT_METRICS,
  SpeedAccuracyGroup,
  SpeedMetric
} from '@/lib/types';
import { deleteReport, getReport, saveReport } from '@/lib/localStore';
import { deleteRemoteReport, loadRemoteReport, subscribeReport, convex, upsertRemoteReport } from '@/lib/convexClient';
import { buildRoleComposition, makeCrew, makeSpeedGroup, roleSlotsForMode, syncCrewDependentRows } from '@/lib/reportDefaults';
import { msToTimer, normalizeStoreName, uid } from '@/lib/normalize';
import { calculateSuggestPosition, formatStandard, ICE_TEA_STANDARD_MS, isBaristaOk, isCashierOk, KSK_STANDARD_MS, timerClassName, timerTextToMs } from '@/lib/evaluation';
import { exportProductListPdf } from '@/lib/productListPdf';
import { DEFAULT_PRODUCT_MASTER } from '@/lib/productMaster';
import { makeReadinessIssueSummary } from '@/lib/preparationChecklist';
import { exportProductUsageExcel } from '@/lib/productUsageExcel';

const quickSections = [
  { id: 'general', icon: '01', label: 'General' },
  { id: 'crew', icon: '02', label: 'Crew' },
  { id: 'behavior', icon: '03', label: 'Behavior' },
  { id: 'crew-speed', icon: '04', label: 'Penilaian' },
  { id: 'team-speed', icon: '05', label: 'Team' },
  { id: 'summary', icon: '06', label: 'Summary' },
  { id: 'leftover', icon: '07', label: 'Sisa' },
  { id: 'documentation', icon: '08', label: 'Dok' },
  { id: 'layout', icon: '09', label: 'Layout' },
  { id: 'planogram', icon: '10', label: 'Plano' }
] as const;

type SectionId = (typeof quickSections)[number]['id'];

type GapAssessment = 'OK' | 'Learning' | 'Non Learning' | '';

const LEVEL_SORT_ORDER = new Map(CREW_LEVELS.map((level, index) => [level, index]));
const BEHAVIOR_LEARNING_CORRECTION = 'Refreshment ulang oleh fasilitator';
const BEHAVIOR_NON_LEARNING_CORRECTION = 'Sosialisasi ulang oleh fasilitator';
const SPEED_LEARNING_CORRECTION = 'Refreshment dan praktik ulang';
const SPEED_NON_LEARNING_CORRECTION = 'Sosialisasi, Evaluasi dan praktik ulang';
const SUMMARY_AUTO_CORRECTION = 'Rekomendasi STO/Order/Reservasi Order/Pembelian Pettycash';

function hasMeaningfulText(value?: string) {
  const text = String(value ?? '').trim();
  return Boolean(text && text !== '-');
}

function joinCorrection(parts: string[]) {
  return Array.from(new Set(parts.filter(Boolean))).join(' / ') || '-';
}

function behaviorCorrection(gapLearning?: string, gapNonLearning?: string) {
  return joinCorrection([
    hasMeaningfulText(gapLearning) ? BEHAVIOR_LEARNING_CORRECTION : '',
    hasMeaningfulText(gapNonLearning) ? BEHAVIOR_NON_LEARNING_CORRECTION : ''
  ]);
}

function speedCorrection(gapLearning?: string, gapNonLearning?: string) {
  return joinCorrection([
    hasMeaningfulText(gapLearning) ? SPEED_LEARNING_CORRECTION : '',
    hasMeaningfulText(gapNonLearning) ? SPEED_NON_LEARNING_CORRECTION : ''
  ]);
}

function normalizeGapList(value?: string) {
  return String(value ?? '')
    .split('\n')
    .map((item) => item.trim())
    .filter((item) => item && item !== '-');
}

function addGapItem(value: string | undefined, item: string) {
  const list = normalizeGapList(value).filter((line) => line !== item);
  return [...list, item].join('\n') || '-';
}

function removeGapItem(value: string | undefined, item: string) {
  const next = normalizeGapList(value).filter((line) => line !== item).join('\n');
  return next || '-';
}

function gapAssessmentFor(row: CrewSpeedRow, metric: SpeedMetric): GapAssessment {
  if (row.values[metric] === 'Y') return 'OK';
  if (normalizeGapList(row.gapLearning).includes(metric)) return 'Learning';
  if (normalizeGapList(row.gapNonLearning).includes(metric)) return 'Non Learning';
  return '';
}

function sortCrewsByLevel(crews: ReportData['crews']) {
  return [...crews].sort((a, b) => (LEVEL_SORT_ORDER.get(a.level) ?? 999) - (LEVEL_SORT_ORDER.get(b.level) ?? 999) || a.name.localeCompare(b.name));
}

function appendNextNumberLine(value: string) {
  const clean = value && value !== '-' ? value.trimEnd() : '';
  const numbers = clean
    .split('\n')
    .map((line) => Number(line.trim().match(/^(\d+)\./)?.[1] ?? 0))
    .filter(Boolean);
  const nextNumber = numbers.length ? Math.max(...numbers) + 1 : 1;
  const prefix = clean ? '\n' : '';
  return `${clean}${prefix}${nextNumber}. `;
}


function updateArrayItem<T extends { id?: string; crewId?: string }>(items: T[], key: string, patch: Partial<T>): T[] {
  return items.map((item) => ((item.id ?? item.crewId) === key ? { ...item, ...patch } : item));
}

function IconButton({ icon, label, className = '', disabled, onClick, type = 'button' }: { icon: string; label: string; className?: string; disabled?: boolean; onClick?: () => void; type?: 'button' | 'submit' }) {
  return <button type={type} className={`icon-btn ${className}`} disabled={disabled} onClick={onClick} title={label} aria-label={label}><span>{icon}</span><b>{label}</b></button>;
}

function MetricToggle({ label, checked, onChange }: { label: string; checked: boolean; onChange: (checked: boolean) => void }) {
  return (
    <label className={`metric-toggle ${checked ? 'checked' : ''}`}>
      <span>{label}</span>
      <input type="checkbox" checked={checked} onChange={(event) => onChange(event.target.checked)} />
      <b>{checked ? 'OK' : '-'}</b>
    </label>
  );
}

function AssessmentToggle({ label, value, onChange }: { label: string; value: GapAssessment; onChange: (value: GapAssessment) => void }) {
  return (
    <div className={
      'assessment-toggle ' +
      (value === 'OK' ? 'ok' : value === 'Learning' ? 'learning' : value === 'Non Learning' ? 'non-learning' : '')
    }>
      <b>{label}</b>
      <div>
        <button type="button" className={value === 'OK' ? 'active' : ''} onClick={() => onChange('OK')}>OK</button>
        <button type="button" className={value === 'Learning' ? 'active' : ''} onClick={() => onChange('Learning')}>Gap Learning</button>
        <button type="button" className={value === 'Non Learning' ? 'active' : ''} onClick={() => onChange('Non Learning')}>Gap Non Learning</button>
      </div>
    </div>
  );
}

function NumberButtons({ onPick }: { onPick: () => void }) {
  return (
    <div className="number-button-row single-number-row">
      <button type="button" onClick={onPick}>+ Nomor</button>
    </div>
  );
}

type RichAction = 'number' | 'bullet' | 'bold' | 'italic' | 'underline';

function nextNumberText(value: string) {
  return appendNextNumberLine(value);
}

function appendBulletLine(value: string) {
  const clean = value && value !== '-' ? value.trimEnd() : '';
  return `${clean}${clean ? '\n' : ''}• `;
}

function wrapText(value: string, textarea: HTMLTextAreaElement | null, before: string, after: string, placeholder = 'teks') {
  const text = value === '-' ? '' : value;
  const start = textarea?.selectionStart ?? text.length;
  const end = textarea?.selectionEnd ?? text.length;
  const selected = text.slice(start, end) || placeholder;
  const next = `${text.slice(0, start)}${before}${selected}${after}${text.slice(end)}`;
  const cursor = start + before.length + selected.length + after.length;
  window.setTimeout(() => {
    textarea?.focus();
    textarea?.setSelectionRange(cursor, cursor);
  }, 0);
  return next || '-';
}

function RichTextarea({ value, onChange, placeholder }: { value: string; onChange: (value: string) => void; placeholder?: string }) {
  const textareaRef = useRef<HTMLTextAreaElement | null>(null);
  function apply(action: RichAction) {
    let next = value;
    if (action === 'number') next = nextNumberText(value);
    if (action === 'bullet') next = appendBulletLine(value);
    if (action === 'bold') next = wrapText(value, textareaRef.current, '**', '**');
    if (action === 'italic') next = wrapText(value, textareaRef.current, '_', '_');
    if (action === 'underline') next = wrapText(value, textareaRef.current, '<u>', '</u>');
    onChange(next);
  }
  return (
    <div className="rich-textarea">
      <div className="rich-toolbar" aria-label="Format text">
        <button type="button" onClick={() => apply('number')}>1.</button>
        <button type="button" onClick={() => apply('bullet')}>•</button>
        <button type="button" onClick={() => apply('bold')}><b>B</b></button>
        <button type="button" onClick={() => apply('italic')}><i>I</i></button>
        <button type="button" onClick={() => apply('underline')}><u>U</u></button>
      </div>
      <textarea ref={textareaRef} value={value} placeholder={placeholder} onChange={(event) => onChange(event.target.value)} />
    </div>
  );
}

function CrewTimerControl({ label, value, standardMs, onSave }: { label: string; value: string; standardMs: number; onSave: (value: string) => void }) {
  const [running, setRunning] = useState(false);
  const [elapsed, setElapsed] = useState(timerTextToMs(value) ?? 0);
  const startRef = useRef<number | null>(null);

  useEffect(() => {
    if (!running) setElapsed(timerTextToMs(value) ?? 0);
  }, [value, running]);

  useEffect(() => {
    if (!running) return;
    const timer = window.setInterval(() => {
      if (startRef.current != null) setElapsed(Date.now() - startRef.current);
    }, 90);
    return () => window.clearInterval(timer);
  }, [running]);

  function start() {
    if (running) return;
    startRef.current = Date.now() - elapsed;
    setRunning(true);
  }

  function stop() {
    if (startRef.current == null) return;
    const total = Date.now() - startRef.current;
    startRef.current = null;
    setElapsed(total);
    setRunning(false);
    onSave(msToTimer(total));
  }

  function reset() {
    startRef.current = null;
    setElapsed(0);
    setRunning(false);
    onSave('');
  }

  const statusClass = running ? 'running' : timerClassName(value, standardMs);
  return (
    <div className={
      'crew-timer-control ' + statusClass
    }>
      <div className="mini-timer-label">{label} max {formatStandard(standardMs)}</div>
      <button type="button" className="mini-timer-value mini-timer-button" onClick={running ? stop : start} title="Tap angka untuk mulai / stop timer">
        <span className="timer-play-stop">{running ? 'STOP' : 'PLAY'}</span>
        {running ? msToTimer(elapsed) : (value || '00:00')}
      </button>
      <input
        className="mini-timer-manual"
        value={value}
        disabled={running}
        placeholder="mm:ss"
        inputMode="numeric"
        onChange={(event) => onSave(event.target.value)}
      />
      <div className="mini-timer-actions">
        <IconButton icon="↺" label="Reset" className="secondary small-icon" onClick={reset} />
      </div>
      <small className="mini-note">Tap angka untuk mulai / stop; manual boleh diedit.</small>
    </div>
  );
}

function QrModal({ title, url, onClose }: { title: string; url: string; onClose: () => void }) {
  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div className="modal-card qr-modal" onClick={(event) => event.stopPropagation()}>
        <div className="section-header compact-header"><h2>{title}</h2><IconButton icon="✕" label="Tutup" className="secondary" onClick={onClose} /></div>
        <QRCodeCanvas value={url} size={380} includeMargin />
        <input readOnly value={url} onFocus={(event) => event.currentTarget.select()} />
      </div>
    </div>
  );
}

function productDisplayName(item: ProductMasterItem) {
  return `${item.category} - ${item.name}${item.article ? ` (${item.article})` : ''}`;
}

function ProductSelect({ master, value, onChange }: { master: ProductMasterItem[]; value: string; onChange: (item: ProductMasterItem) => void }) {
  const [query, setQuery] = useState('');
  const selected = master.find((item) => item.name === value) ?? master[0];
  const normalizedQuery = query.trim().toLowerCase();
  const filtered = normalizedQuery
    ? master.filter((item) => [item.category, item.article, item.name].join(' ').toLowerCase().includes(normalizedQuery)).slice(0, 90)
    : master;
  const kitchen = filtered.filter((item) => item.category === 'Kitchen');
  const beverage = filtered.filter((item) => item.category === 'Beverage');
  return (
    <div className="product-search-select">
      <div className="product-search-row">
        <span aria-hidden="true">⌕</span>
        <input
          type="search"
          value={query}
          placeholder="Search produk / article..."
          onChange={(event) => setQuery(event.target.value)}
        />
      </div>
      <select value={selected?.id ?? ''} onChange={(event) => {
        const item = master.find((option) => option.id === event.target.value);
        if (item) onChange(item);
      }}>
        <option value="">Pilih produk</option>
        {beverage.length ? <optgroup label="Beverage">{beverage.map((item) => <option key={item.id} value={item.id}>{productDisplayName(item)}</option>)}</optgroup> : null}
        {kitchen.length ? <optgroup label="Kitchen">{kitchen.map((item) => <option key={item.id} value={item.id}>{productDisplayName(item)}</option>)}</optgroup> : null}
      </select>
      {normalizedQuery && filtered.length ? (
        <div className="product-suggestion-list">
          {filtered.slice(0, 6).map((item) => (
            <button type="button" key={item.id} onClick={() => { onChange(item); setQuery(''); }}>
              <b>{item.name}</b><small>{item.category} • {item.article || '-'}</small>
            </button>
          ))}
        </div>
      ) : null}
      {normalizedQuery && !filtered.length ? <small className="product-search-empty">Produk tidak ditemukan.</small> : null}
    </div>
  );
}

function RoleComposer({ group, report, onChange }: { group: SpeedAccuracyGroup; report: ReportData; onChange: (patch: Partial<SpeedAccuracyGroup>) => void }) {
  const selectableCrews = sortCrewsByLevel(report.crews).filter((crew) => crew.name.trim());
  const slots = roleSlotsForMode(group.modeLabel);
  const assignments = group.roleAssignments ?? {};

  function updateSlot(role: GroupRole, roleIndex: number, name: string) {
    const nextAssignments: SpeedAccuracyGroup['roleAssignments'] = {
      Cashier: [...(assignments.Cashier ?? [])],
      Barista: [...(assignments.Barista ?? [])],
      Support: [...(assignments.Support ?? [])]
    };
    const arr = [...(nextAssignments[role] ?? [])];
    arr[roleIndex] = name;
    nextAssignments[role] = arr;
    const teamMembers = Object.values(nextAssignments).flat().filter(Boolean).join('\n');
    onChange({ roleAssignments: nextAssignments, teamMembers, roleComposition: buildRoleComposition(group.modeLabel, nextAssignments) });
  }

  if (!selectableCrews.length) return <p className="muted">Belum ada data crew. Tambahkan crew di Section 2 terlebih dahulu.</p>;

  const roleCounter: Partial<Record<GroupRole, number>> = {};
  return (
    <div className="role-composer">
      {slots.map((role, slotIndex) => {
        const index = roleCounter[role] ?? 0;
        roleCounter[role] = index + 1;
        return (
          <Field key={`${role}-${slotIndex}`} label={`${role} ${index + 1}`}>
            <select value={(assignments[role] ?? [])[index] ?? ''} onChange={(event) => updateSlot(role, index, event.target.value)}>
              <option value="">Pilih Crew</option>
              {selectableCrews.map((crew) => <option key={crew.id} value={crew.name}>{crew.name}</option>)}
            </select>
          </Field>
        );
      })}
    </div>
  );
}

function groupHasCompleteRoles(group: SpeedAccuracyGroup) {
  const slots = roleSlotsForMode(group.modeLabel);
  const required = slots.reduce<Partial<Record<GroupRole, number>>>((acc, role) => ({ ...acc, [role]: (acc[role] ?? 0) + 1 }), {});
  return (Object.entries(required) as [GroupRole, number][]).every(([role, count]) => (group.roleAssignments?.[role] ?? []).filter(Boolean).length >= count);
}

function BehaviorCrewCard({ row, crewName, defaultOpen, onChange }: { row: CrewBehaviorRow; crewName: string; defaultOpen?: boolean; onChange: (patch: Partial<CrewBehaviorRow>) => void }) {
  const okCount = BEHAVIOR_METRICS.filter((metric) => row.values[metric] === 'Y').length;

  function updateGap(field: 'gapLearning' | 'gapNonLearning', value: string) {
    const nextLearning = field === 'gapLearning' ? value : row.gapLearning;
    const nextNonLearning = field === 'gapNonLearning' ? value : row.gapNonLearning;
    onChange({ [field]: value, correction: behaviorCorrection(nextLearning, nextNonLearning) });
  }

  return (
    <details className="observation-card collapsible-card" open={defaultOpen}>
      <summary className="observation-summary">
        <span><b>{crewName || '-'}</b><small>Crew Behavior</small></span>
        <em>{okCount}/{BEHAVIOR_METRICS.length} OK</em>
      </summary>
      <div className="metric-chip-grid behavior-grid">
        {BEHAVIOR_METRICS.map((metric) => (
          <MetricToggle key={metric} label={metric} checked={row.values[metric] === 'Y'} onChange={(checked) => onChange({ values: { ...row.values, [metric]: checked ? 'Y' : 'N' } })} />
        ))}
      </div>
      <div className="grid grid-3 compact-fields">
        <Field label="Gap Learning"><textarea value={row.gapLearning} onChange={(e) => updateGap('gapLearning', e.target.value)} /></Field>
        <Field label="Gap Non-Learning"><textarea value={row.gapNonLearning} onChange={(e) => updateGap('gapNonLearning', e.target.value)} /></Field>
        <Field label="Correction"><textarea value={row.correction} onChange={(e) => onChange({ correction: e.target.value })} /></Field>
      </div>
    </details>
  );
}

function SpeedCrewCard({ row, crewName, defaultOpen, onChange }: { row: CrewSpeedRow; crewName: string; defaultOpen?: boolean; onChange: (patch: Partial<CrewSpeedRow>) => void }) {
  const cashierOk = isCashierOk(row);
  const baristaOk = isBaristaOk(row);
  const suggestPosition = calculateSuggestPosition(row) || 'Belum Memenuhi';

  function updateMetric(metric: SpeedMetric, result: GapAssessment) {
    const nextValues = { ...row.values, [metric]: result === 'OK' ? 'Y' : 'N' };
    let nextLearning = removeGapItem(row.gapLearning, metric);
    let nextNonLearning = removeGapItem(row.gapNonLearning, metric);
    if (result === 'Learning') nextLearning = addGapItem(nextLearning, metric);
    if (result === 'Non Learning') nextNonLearning = addGapItem(nextNonLearning, metric);
    onChange({ values: nextValues, gapLearning: nextLearning, gapNonLearning: nextNonLearning, correction: speedCorrection(nextLearning, nextNonLearning) });
  }

  function updateGap(field: 'gapLearning' | 'gapNonLearning', value: string) {
    const nextLearning = field === 'gapLearning' ? value : row.gapLearning;
    const nextNonLearning = field === 'gapNonLearning' ? value : row.gapNonLearning;
    onChange({ [field]: value, correction: speedCorrection(nextLearning, nextNonLearning) });
  }

  return (
    <details className="observation-card speed-observation-card collapsible-card" open={defaultOpen}>
      <summary className="observation-summary">
        <span><b>{crewName || '-'}</b><small>Cashier {cashierOk ? 'OK' : 'Belum Memenuhi'} / Barista {baristaOk ? 'OK' : 'Belum Memenuhi'}</small></span>
        <em>{suggestPosition}</em>
      </summary>
      <div className="test-split-grid">
        <div className="subsection-panel assessment-panel">
          <div className="subsection-title split-title"><span>Penilaian Cashier</span><b>{cashierOk ? 'OK' : 'Belum Memenuhi'}</b></div>
          <div className="assessment-list">
            {SPEED_CASHIER_METRICS.map((metric) => (
              <AssessmentToggle key={metric} label={metric} value={gapAssessmentFor(row, metric)} onChange={(result) => updateMetric(metric, result)} />
            ))}
          </div>
        </div>
        <div className="subsection-panel assessment-panel beverage-panel">
          <div className="subsection-title split-title"><span>Penilaian Beverage / Barista</span><b>{baristaOk ? 'OK' : 'Belum Memenuhi'}</b></div>
          <div className="barista-timer-grid">
            <div className="subsection-panel timer-subcard">
              <div className="subsection-title">KSK</div>
              <AssessmentToggle label="KSK Sesuai SOP" value={gapAssessmentFor(row, 'KSK Sesuai SOP')} onChange={(result) => updateMetric('KSK Sesuai SOP', result)} />
              <CrewTimerControl label="Waktu KSK" value={row.kskTime} standardMs={KSK_STANDARD_MS} onSave={(value) => onChange({ kskTime: value })} />
            </div>
            <div className="subsection-panel timer-subcard">
              <div className="subsection-title">ICE TEA</div>
              <AssessmentToggle label="ICE TEA Sesuai SOP" value={gapAssessmentFor(row, 'ICE TEA Sesuai SOP')} onChange={(result) => updateMetric('ICE TEA Sesuai SOP', result)} />
              <CrewTimerControl label="Waktu ICE TEA" value={row.iceTeaTime} standardMs={ICE_TEA_STANDARD_MS} onSave={(value) => onChange({ iceTeaTime: value })} />
            </div>
          </div>
        </div>
      </div>
      <div className="grid grid-3 compact-fields">
        <Field label="Gap Learning"><textarea value={row.gapLearning} onChange={(e) => updateGap('gapLearning', e.target.value)} /></Field>
        <Field label="Gap Non-Learning"><textarea value={row.gapNonLearning} onChange={(e) => updateGap('gapNonLearning', e.target.value)} /></Field>
        <Field label="Correction"><textarea value={row.correction} onChange={(e) => onChange({ correction: e.target.value })} /></Field>
      </div>
    </details>
  );
}

function SpeedTestPanel({ type, slotLabel, row, crewId, crews, blockedCrewIds = [], onCrewChange, onChange }: { type: 'cashier' | 'barista'; slotLabel: string; row: CrewSpeedRow | null; crewId: string; crews: ReportData['crews']; blockedCrewIds?: string[]; onCrewChange: (crewId: string) => void; onChange: (patch: Partial<CrewSpeedRow>) => void }) {
  const crew = crews.find((item) => item.id === crewId);
  const title = type === 'cashier' ? 'Test Cashier' : 'Test Barista';
  const statusOk = row ? (type === 'cashier' ? isCashierOk(row) : isBaristaOk(row)) : false;

  function updateMetric(metric: SpeedMetric, checked: boolean) {
    if (!row) return;
    onChange({ values: { ...row.values, [metric]: checked ? 'Y' : 'N' } });
  }

  function updateGap(field: 'gapLearning' | 'gapNonLearning', value: string) {
    if (!row) return;
    const nextLearning = field === 'gapLearning' ? value : row.gapLearning;
    const nextNonLearning = field === 'gapNonLearning' ? value : row.gapNonLearning;
    onChange({ [field]: value, correction: speedCorrection(nextLearning, nextNonLearning) });
  }

  return (
    <div className={`speed-test-panel ${type}`}>
      <div className="speed-test-panel-head">
        <div>
          <p className="eyebrow">{slotLabel} • {title}</p>
          <h3>{crew?.name || 'Pilih Crew'}</h3>
        </div>
        <span className={statusOk ? 'status-pill live' : 'status-pill'}>{statusOk ? 'OK' : 'Belum Memenuhi'}</span>
      </div>
      <Field label="Pilih Crew">
        <select value={crewId} onChange={(event) => onCrewChange(event.target.value)}>
          <option value="">Pilih Crew</option>
          {crews.map((item) => <option key={item.id} value={item.id} disabled={blockedCrewIds.includes(item.id)}>{item.name || item.nik || 'Crew tanpa nama'}{blockedCrewIds.includes(item.id) ? ' - sudah dipakai di penilaian lain' : ''}</option>)}
        </select>
      </Field>
      {!row ? <p className="muted">Pilih crew untuk mulai penilaian.</p> : null}
      {row && type === 'cashier' ? (
        <div className="metric-chip-grid cashier-grid simple-speed-grid">
          {SPEED_CASHIER_METRICS.map((metric) => (
            <MetricToggle key={metric} label={metric} checked={row.values[metric] === 'Y'} onChange={(checked) => updateMetric(metric, checked)} />
          ))}
        </div>
      ) : null}
      {row && type === 'barista' ? (
        <div className="barista-timer-grid section4-timer-grid">
          <div className="subsection-panel timer-subcard">
            <div className="subsection-title">KSK</div>
            <MetricToggle label="KSK Sesuai SOP" checked={row.values['KSK Sesuai SOP'] === 'Y'} onChange={(checked) => updateMetric('KSK Sesuai SOP', checked)} />
            <CrewTimerControl label="Waktu KSK" value={row.kskTime} standardMs={KSK_STANDARD_MS} onSave={(value) => onChange({ kskTime: value })} />
          </div>
          <div className="subsection-panel timer-subcard">
            <div className="subsection-title">ICE TEA</div>
            <MetricToggle label="ICE TEA Sesuai SOP" checked={row.values['ICE TEA Sesuai SOP'] === 'Y'} onChange={(checked) => updateMetric('ICE TEA Sesuai SOP', checked)} />
            <CrewTimerControl label="Waktu ICE TEA" value={row.iceTeaTime} standardMs={ICE_TEA_STANDARD_MS} onSave={(value) => onChange({ iceTeaTime: value })} />
          </div>
        </div>
      ) : null}

    </div>
  );
}

function getProgressSummary(report: ReportData) {
  const checks = [
    { ok: Boolean(report.storeName.trim()), label: 'Nama store' },
    { ok: Boolean(report.general.storeLeader.trim()), label: 'Store Leader' },
    { ok: Boolean((report.general.storeCode || '').trim()), label: 'Kode Toko' },
    { ok: Boolean(report.general.areaManager.trim()), label: 'Area Manager' },
    { ok: Boolean((report.general.regionalManager || '').trim()), label: 'Regional Manager' },
    { ok: Boolean(report.general.facilitator.trim()), label: 'Fasilitator 1' },
    { ok: Boolean((report.general.facilitator2 || '').trim()), label: 'Fasilitator 2' },
    { ok: Boolean(report.general.coverPhotoUrl), label: 'Foto cover' },
    { ok: report.crews.length > 0, label: 'Data crew' },
    { ok: report.crews.every((crew) => crew.name && crew.nik), label: 'Nama/NIK crew' },
    { ok: report.crews.every((crew) => crew.photoUrl || crew.groomingPhotoUrl), label: 'Foto crew' },
    { ok: report.behaviorRows.some((row) => BEHAVIOR_METRICS.some((metric) => row.values[metric] === 'Y')), label: 'Crew behavior' },
    { ok: report.speedRows.some((row) => row.kskTime || row.iceTeaTime), label: 'Timer crew KSK/ICE' },
    { ok: report.speedGroups.every((group) => group.teamMembers.trim()), label: 'Komposisi role kelompok' },
    { ok: report.speedGroups.some((group) => group.transactions.some((trx) => trx.actualTime)), label: 'Timer customer' },
    { ok: report.documentationPhotos.length > 0, label: 'Dokumentasi' },
    { ok: report.layoutCounterPhotos.length > 0, label: 'Layout Counter' },
    { ok: report.planogramPhotos.length > 0, label: 'Planogram' }
  ];
  const completed = checks.filter((item) => item.ok).length;
  const percent = Math.round((completed / checks.length) * 100);
  return { percent, completed, total: checks.length, missing: checks.filter((item) => !item.ok).map((item) => item.label).slice(0, 6) };
}

async function parseProductMasterExcel(file: File): Promise<ProductMasterItem[]> {
  const XLSX = await import('xlsx');
  const workbook = XLSX.read(await file.arrayBuffer(), { type: 'array' });
  const items: ProductMasterItem[] = [];
  workbook.SheetNames.forEach((sheetName) => {
    const sheet = workbook.Sheets[sheetName];
    const rows = XLSX.utils.sheet_to_json<Record<string, unknown>>(sheet, { header: 1, defval: '' }) as unknown as unknown[][];
    rows.forEach((row, rowIndex) => {
      const article = String(row[1] ?? '').replace(/\.0$/, '').trim();
      const name = String(row[2] ?? '').trim();
      if (!article || !name || name.toLowerCase().includes('nama menu') || rowIndex < 15) return;
      if (!/^\d+/.test(article)) return;
      const category = sheetName.toLowerCase().includes('bev') ? 'Beverage' : 'Kitchen';
      items.push({ id: `master_${category}_${article}_${items.length}`, category, article, name });
    });
  });
  const dedup = new Map(items.map((item) => [`${item.category}-${item.article}-${item.name}`, item]));
  return Array.from(dedup.values());
}

export default function FacilitatorEditor() {
  const params = useParams<{ id: string }>();
  const searchParams = useSearchParams();
  const id = params.id;
  const [report, setReport] = useState<ReportData | null>(null);
  const [status, setStatus] = useState('Loading data...');
  const [activeSection, setActiveSection] = useState<SectionId>('general');
  const [audienceUrl, setAudienceUrl] = useState('');
  const [timerUrl, setTimerUrl] = useState('');
  const [checklistUrl, setChecklistUrl] = useState('');
  const [leftoverUrl, setLeftoverUrl] = useState('');
  const [qrModal, setQrModal] = useState<{ title: string; url: string } | null>(null);
  const [showProductAdmin, setShowProductAdmin] = useState(false);
  const [openGroupId, setOpenGroupId] = useState('');
  const [adminClickCount, setAdminClickCount] = useState(0);
  const [busyLabel, setBusyLabel] = useState('');
  const [speedTestRoles, setSpeedTestRoles] = useState<('cashier' | 'barista')[]>(['cashier', 'barista']);
  const [speedTestCrewIds, setSpeedTestCrewIds] = useState<string[]>(['', '']);
  const [transactionIndexes, setTransactionIndexes] = useState<Record<string, number>>({});
  const skipAutosaveRef = useRef(false);
  const lastSnapshotRef = useRef('');
  const dirtyUntilRef = useRef(0);
  const touchStartXRef = useRef<number | null>(null);

  async function load(fromRealtime = false) {
    if (fromRealtime && Date.now() < dirtyUntilRef.current) return;
    let loaded: ReportData | null = null;
    try { loaded = await loadRemoteReport(id); } catch { /* fallback */ }
    loaded = loaded ?? getReport(id);
    if (loaded) {
      const synced = syncCrewDependentRows(loaded);
      skipAutosaveRef.current = true;
      lastSnapshotRef.current = JSON.stringify(synced);
      setReport(synced);
      setStatus(fromRealtime ? 'Data realtime terupdate.' : 'Data loaded.');
    } else {
      setStatus('Data NSO tidak ditemukan. Kembali ke history dan buat NSO baru.');
    }
  }

  useEffect(() => { load(); }, [id]);

  useEffect(() => {
    const section = searchParams.get('section') as SectionId | null;
    if (section && quickSections.some((item) => item.id === section)) setActiveSection(section);
  }, [searchParams]);

  useEffect(() => {
    if (!report) return;
    setAudienceUrl(`${window.location.origin}/audience/${report.audienceToken}`);
    setTimerUrl(`${window.location.origin}/timer/${report.audienceToken}`);
    setChecklistUrl(`${window.location.origin}/checklist/${report.audienceToken}`);
    setLeftoverUrl(`${window.location.origin}/leftover/${report.audienceToken}`);
  }, [report?.audienceToken]);

  useEffect(() => {
    if (!report) return;
    const snapshot = JSON.stringify(report);
    if (skipAutosaveRef.current) {
      skipAutosaveRef.current = false;
      lastSnapshotRef.current = snapshot;
      return;
    }
    if (snapshot === lastSnapshotRef.current) return;
    const timeout = window.setTimeout(async () => {
      const synced = syncCrewDependentRows({ ...report, updatedAt: new Date().toISOString() });
      try {
        if (convex) await upsertRemoteReport(synced);
        else saveReport(synced);
        setStatus(convex ? 'Autosaved ke database.' : 'Autosaved lokal. Aktifkan Convex untuk realtime multi-device.');
      } catch {
        saveReport(synced);
        setStatus('Autosaved lokal. Database belum aktif / tidak bisa diakses.');
      }
      lastSnapshotRef.current = JSON.stringify(synced);
      dirtyUntilRef.current = Date.now() + 700;
    }, 850);
    return () => window.clearTimeout(timeout);
  }, [report]);

  useEffect(() => {
    const unsub = subscribeReport(id, () => load(true));
    return unsub;
  }, [id]);

  const productMaster = report?.productMaster?.length ? report.productMaster : DEFAULT_PRODUCT_MASTER;
  const crewById = useMemo(() => new Map(report?.crews.map((crew) => [crew.id, crew]) ?? []), [report?.crews]);
  const activeGroup = useMemo(() => report?.speedGroups.find((group) => group.timerEnabled) ?? null, [report]);
  const sortedCrews = useMemo(() => report ? sortCrewsByLevel(report.crews) : [], [report?.crews]);
  const orderedBehaviorRows = useMemo(() => sortedCrews.map((crew) => report?.behaviorRows.find((row) => row.crewId === crew.id)).filter(Boolean) as CrewBehaviorRow[], [report?.behaviorRows, sortedCrews]);
  const orderedSpeedRows = useMemo(() => sortedCrews.map((crew) => report?.speedRows.find((row) => row.crewId === crew.id)).filter(Boolean) as CrewSpeedRow[], [report?.speedRows, sortedCrews]);
  const progress = useMemo(() => report ? getProgressSummary(report) : null, [report]);

  useEffect(() => {
    if (!sortedCrews.length) {
      setSpeedTestCrewIds(['', '']);
      return;
    }
    setSpeedTestCrewIds((current) => {
      const next = ['', ''];
      const used = new Set<string>();
      [0, 1].forEach((index) => {
        const currentId = current[index] ?? '';
        const currentValid = currentId && sortedCrews.some((crew) => crew.id === currentId) && !used.has(currentId);
        if (currentValid) {
          next[index] = currentId;
          used.add(currentId);
          return;
        }
        const fallback = sortedCrews.find((crew) => !used.has(crew.id));
        if (fallback) {
          next[index] = fallback.id;
          used.add(fallback.id);
        }
      });
      return next;
    });
  }, [sortedCrews]);

  const speedSlotRows = useMemo(() => speedTestCrewIds.map((crewId) => report?.speedRows.find((row) => row.crewId === crewId) ?? null), [report?.speedRows, speedTestCrewIds]);

  function patch(next: (current: ReportData) => ReportData) {
    dirtyUntilRef.current = Date.now() + 2200;
    setReport((current) => current ? syncCrewDependentRows(next(current)) : current);
  }

  function updateBehavior(crewId: string, nextRow: Partial<CrewBehaviorRow>) {
    patch((r) => ({ ...r, behaviorRows: updateArrayItem(r.behaviorRows, crewId, nextRow) }));
  }

  function updateSpeed(crewId: string, nextRow: Partial<CrewSpeedRow>) {
    patch((r) => ({ ...r, speedRows: updateArrayItem(r.speedRows, crewId, nextRow) }));
  }

  function setSpeedSlotRole(slotIndex: number, role: 'cashier' | 'barista') {
    const otherIndex = slotIndex === 0 ? 1 : 0;
    const currentCrewId = speedTestCrewIds[slotIndex] ?? '';
    const otherCrewId = speedTestCrewIds[otherIndex] ?? '';
    const otherRole = speedTestRoles[otherIndex];
    if (currentCrewId && currentCrewId === otherCrewId && role === otherRole) {
      alert('Crew yang sama hanya boleh dipakai di Penilaian lain untuk role kebalikannya.');
      return;
    }
    setSpeedTestRoles((current) => current.map((value, index) => index === slotIndex ? role : value));
  }

  function setSpeedSlotCrew(slotIndex: number, crewId: string) {
    const otherIndex = slotIndex === 0 ? 1 : 0;
    const otherCrewId = speedTestCrewIds[otherIndex] ?? '';
    const sameCrew = Boolean(crewId && crewId === otherCrewId);
    const sameRole = speedTestRoles[slotIndex] === speedTestRoles[otherIndex];
    if (sameCrew && sameRole) {
      alert('Crew yang sama hanya aktif untuk role kebalikannya di Penilaian lain.');
      return;
    }
    setSpeedTestCrewIds((current) => current.map((value, index) => index === slotIndex ? crewId : value));
  }

  function setTransactionIndex(groupId: string, nextIndex: number, total: number) {
    const maxIndex = Math.max(0, total - 1);
    setTransactionIndexes((current) => ({ ...current, [groupId]: Math.min(maxIndex, Math.max(0, nextIndex)) }));
  }

  function updateGroup(groupId: string, nextGroup: Partial<SpeedAccuracyGroup>) {
    patch((r) => ({ ...r, speedGroups: r.speedGroups.map((g) => g.id === groupId ? { ...g, ...nextGroup } : g) }));
  }

  function updateTransaction(group: SpeedAccuracyGroup, trxId: string, nextTransaction: Partial<SpeedAccuracyGroup['transactions'][number]>) {
    updateGroup(group.id, { transactions: group.transactions.map((trx) => trx.id === trxId ? { ...trx, ...nextTransaction } : trx) });
  }

  function setGroupTimer(groupId: string, enabled: boolean) {
    const group = report?.speedGroups.find((item) => item.id === groupId);
    if (enabled && group && !groupHasCompleteRoles(group)) {
      alert('Tentukan posisi role semua crew terlebih dahulu sebelum mulai timer.');
      return;
    }
    patch((r) => ({
      ...r,
      activeSpeedGroupId: enabled ? groupId : '',
      timerSessionActive: enabled,
      speedGroups: r.speedGroups.map((group) => ({ ...group, timerEnabled: enabled && group.id === groupId }))
    }));
  }

  function updateProduct(group: SpeedAccuracyGroup, trxId: string, productId: string, nextProduct: Partial<ProductLine>) {
    const transaction = group.transactions.find((trx) => trx.id === trxId);
    if (!transaction) return;
    updateTransaction(group, trxId, {
      products: transaction.products.map((product) => product.id === productId ? { ...product, ...nextProduct } : product)
    });
  }

  function addProduct(group: SpeedAccuracyGroup, trxId: string) {
    const transaction = group.transactions.find((trx) => trx.id === trxId);
    const first = productMaster[0];
    if (!transaction || !first) return;
    updateTransaction(group, trxId, { products: [...transaction.products, { id: uid('prd'), product: first.name, article: first.article, category: first.category, qty: 1 }] });
  }

  function deleteProduct(group: SpeedAccuracyGroup, trxId: string, productId: string) {
    const transaction = group.transactions.find((trx) => trx.id === trxId);
    if (!transaction) return;
    const first = productMaster[0];
    const nextProducts = transaction.products.filter((product) => product.id !== productId);
    updateTransaction(group, trxId, { products: nextProducts.length ? nextProducts : first ? [{ id: uid('prd'), product: first.name, article: first.article, category: first.category, qty: 1 }] : [] });
  }

  async function handleMasterUpload(file: File | null) {
    if (!file || !report) return;
    setBusyLabel('Membaca master produk Excel...');
    try {
      const master = await parseProductMasterExcel(file);
      if (!master.length) throw new Error('Master produk tidak ditemukan di Excel.');
      patch((r) => ({ ...r, productMaster: master }));
      setStatus(`Master produk berhasil diupload: ${master.length} item.`);
    } catch (error) {
      alert(error instanceof Error ? error.message : 'Upload master produk gagal.');
    } finally {
      setBusyLabel('');
    }
  }

  async function printProductList() {
    if (!report) return;
    setBusyLabel('Membuat PDF voucher transaksi...');
    try { await exportProductListPdf(report); }
    finally { setBusyLabel(''); }
  }

  async function exportUsageExcel() {
    if (!report) return;
    setBusyLabel('Membuat Excel pemakaian produk...');
    try { await exportProductUsageExcel(report); }
    finally { setBusyLabel(''); }
  }

  async function clearStoreData() {
    if (!report) return;
    const ok = confirm('Clear data store ini? Semua data local, history, database Convex, dan file storage store ini akan dihapus jika terhubung.');
    if (!ok) return;
    setStatus('Menghapus data store...');
    deleteReport(report.id);
    try { await deleteRemoteReport(report.id); } catch { /* local mode fallback */ }
    window.location.href = '/facilitator';
  }

  if (!report) {
    return <main className="app-shell"><AppHeader /><div className="container"><section className="card"><p>{status}</p><Link href="/facilitator">Kembali</Link></section></div></main>;
  }

  function visible(id: SectionId) { return activeSection === id; }

  function openAudienceQr() {
    setQrModal({ title: 'QR Peserta / Audience', url: audienceUrl });
  }

  function openGroupQr(group: SpeedAccuracyGroup) {
    setQrModal({ title: `QR Customer ${group.title}`, url: `${timerUrl}?group=${encodeURIComponent(group.id)}` });
  }

  function openChecklistQr() {
    setQrModal({ title: 'QR Checklist Kesiapan NSO', url: checklistUrl });
  }

  function openLeftoverQr() {
    setQrModal({ title: 'QR Input Sisa Produk', url: leftoverUrl });
  }

  function moveSection(direction: 1 | -1) {
    const index = quickSections.findIndex((section) => section.id === activeSection);
    const nextIndex = Math.min(quickSections.length - 1, Math.max(0, index + direction));
    setActiveSection(quickSections[nextIndex].id);
  }

  return (
    <main
      className="app-shell facilitator-app"
      onTouchStart={(event) => { touchStartXRef.current = event.touches[0]?.clientX ?? null; }}
      onTouchEnd={(event) => {
        if (touchStartXRef.current == null) return;
        const delta = event.changedTouches[0].clientX - touchStartXRef.current;
        touchStartXRef.current = null;
        if (Math.abs(delta) > 70) moveSection(delta < 0 ? 1 : -1);
      }}
    >
      <AppHeader title={`NSO - ${report.storeName}`} />
      <div className="container">
        <div className="quick-nav icon-quick-nav no-print">
          {quickSections.filter((section) => section.id !== 'leftover').map((section) => (
            <button key={section.id} className={activeSection === section.id ? 'active' : ''} onClick={() => setActiveSection(section.id)} title={section.label}>
              <span>{section.icon}</span><b>{section.label}</b>
            </button>
          ))}
          <Link href={`/report/${report.id}`} title="Preview PDF"><span>PDF</span><b>PDF</b></Link>
          {quickSections.filter((section) => section.id === 'leftover').map((section) => (
            <button key={section.id} className={activeSection === section.id ? 'active' : ''} onClick={() => setActiveSection(section.id)} title={section.label}>
              <span>{section.icon}</span><b>{section.label}</b>
            </button>
          ))}
          <button className="nav-danger" onClick={clearStoreData} title="Clear Data Store"><span>DEL</span><b>Clear</b></button>
        </div>

        <section className={`command-center card no-print ${activeSection === 'general' ? '' : 'compact-command-center'}`}>
          {activeSection === 'general' ? (
            <>
              <div>
                <p className="eyebrow">Command Center</p>
                <h1>{report.storeName}</h1>
                <p className="muted">{status}</p>
              </div>
              <div className="stat-grid">
                <div className="stat-card"><span>Crew</span><b>{report.crews.length}</b></div>
                <div className="stat-card"><span>Audience</span><b>{report.crews.filter((crew) => crew.createdSource === 'audience').length}</b></div>
                <div className="stat-card"><span>Timer Aktif</span><b>{activeGroup ? activeGroup.title.replace('KELOMPOK ', 'K') : '-'}</b></div>
              </div>
            </>
          ) : null}
          <div className="actions command-actions icon-action-row">
            <IconButton icon="QR" label="QR Audience" className="blue" onClick={openAudienceQr} />
            <Link className="icon-btn green" href={`/report/${report.id}`} title="Generate PDF"><span>PDF</span><b>PDF</b></Link>
          </div>
          {progress ? (
            <div className="progress-panel">
              <div className="progress-head"><b>{progress.percent}% lengkap</b><span>{progress.completed}/{progress.total} item</span></div>
              <div className="progress-bar"><i style={{ width: `${progress.percent}%` }} /></div>
              {activeSection === 'general' ? (progress.missing.length ? <p>Belum lengkap: {progress.missing.join(', ')}</p> : <p>Semua field utama sudah lengkap.</p>) : null}
            </div>
          ) : null}
        </section>

        {visible('general') ? (
          <section className="card section-card" id="general">
            <div className="section-header">
              <div><h2 className="section-title">Section 1 - Cover & General Information</h2></div>
              <div className="actions"><Link className="icon-btn blue" href={`/report/${report.id}`} title="Generate PDF"><span>PDF</span><b>Preview PDF</b></Link></div>
            </div>
            <div className="grid grid-3">
              <Field label="Nama Store"><input required value={report.storeName} onChange={(e) => patch((r) => ({ ...r, storeName: e.target.value.toUpperCase(), storeKey: r.general.storeCode || normalizeStoreName(e.target.value) }))} autoCapitalize="characters" style={{ textTransform: 'uppercase' }} /></Field>
              <Field label="Store Leader"><input required value={report.general.storeLeader} onChange={(e) => patch((r) => ({ ...r, general: { ...r.general, storeLeader: e.target.value } }))} /></Field>
              <Field label="Kode Toko"><input required value={report.general.storeCode ?? ''} onChange={(e) => patch((r) => ({ ...r, storeKey: e.target.value.toUpperCase(), general: { ...r.general, storeCode: e.target.value.toUpperCase() } }))} autoCapitalize="characters" style={{ textTransform: 'uppercase' }} /></Field>
              <Field label="Area Manager"><input required value={report.general.areaManager} onChange={(e) => patch((r) => ({ ...r, general: { ...r.general, areaManager: e.target.value } }))} /></Field>
              <Field label="Regional Manager"><input required value={report.general.regionalManager ?? ''} onChange={(e) => patch((r) => ({ ...r, general: { ...r.general, regionalManager: e.target.value } }))} /></Field>
              <Field label="Store Type"><input required value={report.general.storeType} onChange={(e) => patch((r) => ({ ...r, general: { ...r.general, storeType: e.target.value } }))} /></Field>
              <Field label="MPA/MPS"><input required value={report.general.mpaMps} onChange={(e) => patch((r) => ({ ...r, general: { ...r.general, mpaMps: e.target.value } }))} /></Field>
              <Field label="Tanggal Pelaksanaan"><input required type="date" value={report.general.date} onChange={(e) => patch((r) => ({ ...r, general: { ...r.general, date: e.target.value } }))} /></Field>
              <Field label="Nama Fasilitator 1"><select required value={report.general.facilitator} onChange={(e) => patch((r) => ({ ...r, general: { ...r.general, facilitator: e.target.value } }))}><option value="">Pilih Fasilitator</option>{FACILITATORS.map((name) => <option key={name} value={name}>{name}</option>)}</select></Field>
              <Field label="Nama Fasilitator 2"><select required value={report.general.facilitator2 ?? ''} onChange={(e) => patch((r) => ({ ...r, general: { ...r.general, facilitator2: e.target.value } }))}><option value="">Pilih Fasilitator</option>{FACILITATORS.map((name) => <option key={name} value={name}>{name}</option>)}</select></Field>
              <div className="field span-2">
                <label>Upload Foto Cover</label>
                <div className="cover-upload-box">
                  {report.general.coverPhotoUrl ? <img src={report.general.coverPhotoUrl} alt="Cover" className="cover-thumb" /> : <div className="cover-thumb empty">Belum Upload</div>}
                  <div>
                    <div className={`upload-status ${report.general.coverPhotoUrl ? 'ok' : ''}`}>{report.general.coverPhotoUrl ? 'Checklist - foto cover sudah diupload' : 'Foto cover belum diupload'}</div>
                    <ImageInput storeId={report.id} label={report.general.coverPhotoUrl ? 'Ganti Foto Cover' : 'Upload Foto Cover'} aspect="portrait" onUploaded={(urls) => patch((r) => ({ ...r, general: { ...r.general, coverPhotoUrl: urls[0] } }))} />
                  </div>
                </div>
              </div>
            </div>
            <div className="qr-grid" style={{ marginTop: 18 }}>
              <div className="qr-card">
                <button className="qr-click" onClick={openAudienceQr}><QRCodeCanvas value={audienceUrl} size={132} includeMargin /></button>
                <div><h3>QR Peserta / Audience</h3><p className="muted">Klik QR untuk memperbesar.</p><input readOnly value={audienceUrl} onFocus={(event) => event.currentTarget.select()} /></div>
              </div>
            </div>
          </section>
        ) : null}

        {visible('crew') ? (
          <section className="card section-card" id="crew">
            <div className="section-header"><div><h2 className="section-title">Section 2 - Crew Store</h2></div><IconButton icon="＋" label="Tambah Crew" className="green" onClick={() => patch((r) => ({ ...r, crews: [...r.crews, makeCrew()] }))} /></div>
            <div className="crew-card-list">
              {report.crews.length === 0 ? <p className="muted">Belum ada crew.</p> : null}
              {sortedCrews.map((crew) => {
                const fromAudience = crew.createdSource === 'audience';
                const imageUrl = crew.photoUrl || crew.groomingPhotoUrl;
                return (
                  <details className="crew-detail-card" key={crew.id}>
                    <summary>
                      {imageUrl ? <img className="thumb" src={imageUrl} alt={crew.name} /> : <div className="thumb empty-thumb">No Photo</div>}
                      <span><b>{crew.name || 'Nama Crew'}</b><small>{crew.nik || '-'} • {crew.level} • {fromAudience ? 'Audience' : 'Fasilitator'}</small></span>
                      <em>Detail</em>
                    </summary>
                    <div className="grid grid-4 crew-detail-grid">
                      <Field label="Nama"><input value={crew.name} onChange={(e) => patch((r) => ({ ...r, crews: r.crews.map((c) => c.id === crew.id ? { ...c, name: e.target.value.toUpperCase() } : c) }))} /></Field>
                      <Field label="NIK"><input value={crew.nik} inputMode="numeric" pattern="[0-9]*" onChange={(e) => patch((r) => ({ ...r, crews: r.crews.map((c) => c.id === crew.id ? { ...c, nik: e.target.value.replace(/\D/g, '') } : c) }))} /></Field>
                      <Field label="Level"><select value={crew.level} onChange={(e) => patch((r) => ({ ...r, crews: r.crews.map((c) => c.id === crew.id ? { ...c, level: e.target.value as any } : c) }))}>{CREW_LEVELS.map((level) => <option key={level}>{level}</option>)}</select></Field>
                      <div className="field">
                        <label>Foto</label>
                        {fromAudience && imageUrl ? <span className="upload-status ok small-status">Dari audience</span> : null}<ImageInput storeId={report.id} label={imageUrl ? 'Retake / Ganti Foto' : 'Upload Foto'} aspect="portrait" onUploaded={(urls) => patch((r) => ({ ...r, crews: r.crews.map((c) => c.id === crew.id ? { ...c, photoUrl: urls[0] } : c) }))} />
                      </div>
                    </div>
                    <div className="actions right-actions"><IconButton icon="DEL" label="Delete" className="danger small-icon" onClick={() => patch((r) => ({ ...r, crews: r.crews.filter((c) => c.id !== crew.id) }))} /></div>
                  </details>
                );
              })}
            </div>
          </section>
        ) : null}

        {visible('behavior') ? (
          <section className="card section-card" id="behavior">
            <div className="section-header"><div><h2 className="section-title">Section 3 - Crew Behavior</h2></div></div>
            <div className="observation-list">
              {report.behaviorRows.length === 0 ? <p className="muted">Belum ada crew.</p> : null}
              {orderedBehaviorRows.map((row) => <BehaviorCrewCard key={row.crewId} row={row} crewName={crewById.get(row.crewId)?.name ?? '-'} onChange={(nextRow) => updateBehavior(row.crewId, nextRow)} />)}
            </div>
          </section>
        ) : null}

        <section className={`card section-card ${visible('crew-speed') ? '' : 'section-hidden'}`} id="crew-speed">
            <div className="section-header"><div><h2 className="section-title">Section 4 - Speed & Accuracy Crew</h2></div></div>
            <div className="speed-test-controls dual-slot-controls">
              {[0, 1].map((slotIndex) => {
                const otherIndex = slotIndex === 0 ? 1 : 0;
                const sameCrewAcrossSlots = Boolean(speedTestCrewIds[slotIndex] && speedTestCrewIds[slotIndex] === speedTestCrewIds[otherIndex]);
                const lockedRoleForSameCrew = sameCrewAcrossSlots ? speedTestRoles[otherIndex] : null;
                return (
                  <div className="test-slot-toggle" key={slotIndex}>
                    <b>Penilaian {slotIndex + 1}</b>
                    <div>
                      <button
                        type="button"
                        disabled={lockedRoleForSameCrew === 'cashier'}
                        className={`test-role-pill cashier ${speedTestRoles[slotIndex] === 'cashier' ? 'active' : ''}`}
                        onClick={() => setSpeedSlotRole(slotIndex, 'cashier')}
                      >
                        Test Cashier
                      </button>
                      <button
                        type="button"
                        disabled={lockedRoleForSameCrew === 'barista'}
                        className={`test-role-pill barista ${speedTestRoles[slotIndex] === 'barista' ? 'active' : ''}`}
                        onClick={() => setSpeedSlotRole(slotIndex, 'barista')}
                      >
                        Test Barista
                      </button>
                    </div>
                    {lockedRoleForSameCrew ? <small className="role-lock-hint">Nama sama: role harus kebalikan dari Penilaian {otherIndex + 1}.</small> : null}
                  </div>
                );
              })}
            </div>
            {report.speedRows.length === 0 ? <p className="muted">Belum ada crew.</p> : null}
            <div className="speed-test-board both two-slot-speed-board">
              {[0, 1].map((slotIndex) => {
                const crewId = speedTestCrewIds[slotIndex] ?? '';
                return (
                  <SpeedTestPanel
                    key={slotIndex}
                    type={speedTestRoles[slotIndex]}
                    slotLabel={`Penilaian ${slotIndex + 1}`}
                    row={speedSlotRows[slotIndex]}
                    crewId={crewId}
                    crews={sortedCrews}
                    blockedCrewIds={speedTestCrewIds.filter((id, index) => index !== slotIndex && Boolean(id) && speedTestRoles[index] === speedTestRoles[slotIndex])}
                    onCrewChange={(crewId) => setSpeedSlotCrew(slotIndex, crewId)}
                    onChange={(nextRow) => crewId && updateSpeed(crewId, nextRow)}
                  />
                );
              })}
            </div>
          </section>

        {visible('team-speed') ? (
          <section className="card section-card" id="team-speed">
            <div className="section-header">
              <div><h2 className="section-title">Section 5 - Speed & Accuracy Team</h2><p className="muted">Pilih quick section kelompok untuk membuka detail kelompok.</p></div>
              <div className="actions icon-action-row">
                <Link className="icon-btn secondary" href={`/facilitator/${report.id}/products?back=team-speed`} title="Setting Produk"><span>SET</span><b>Setting Produk</b></Link>
                <IconButton icon="＋" label="Tambah Kelompok" className="green" onClick={() => patch((r) => ({ ...r, speedGroups: [...r.speedGroups, makeSpeedGroup(r.speedGroups.length + 1)] }))} />
              </div>
            </div>
            <p className="muted">Timer customer hanya bisa berjalan jika fasilitator mengaktifkan salah satu kelompok.</p>

            <div className="group-tab-row">
              {report.speedGroups.map((group) => (
                <button
                  type="button"
                  key={group.id}
                  className={(openGroupId || report.speedGroups.find((item) => item.timerEnabled)?.id || report.speedGroups[0]?.id) === group.id || group.timerEnabled ? 'active' : ''}
                  onClick={() => setOpenGroupId(group.id)}
                >
                  <span>{group.title}</span>
                  {group.timerEnabled ? <small>Timer Aktif</small> : null}
                </button>
              ))}
            </div>

            <div className="team-group-list single-team-group-list">
              {(() => {
                const group = report.speedGroups.find((item) => item.id === openGroupId) ?? report.speedGroups.find((item) => item.timerEnabled) ?? report.speedGroups[0];
                if (!group) return <p className="muted">Belum ada kelompok.</p>;
                const isTimerLive = Boolean(group.timerEnabled);
                const recordedCount = group.transactions.filter((trx) => trx.actualTime).length;
                const visibleTransactions = group.transactions.slice(0, 4);
                const activeTransactionIndex = Math.min(transactionIndexes[group.id] ?? 0, Math.max(visibleTransactions.length - 1, 0));
                const activeTransaction = visibleTransactions[activeTransactionIndex];
                return (
                  <div className={`card group-card group-card-open ${isTimerLive ? 'live' : ''}`}>
                    <div className="group-summary static-summary">
                      <span><b>{group.title}</b><small>{group.modeLabel}</small></span>
                      <em className={isTimerLive ? 'live' : ''}>{isTimerLive ? 'Timer Aktif' : recordedCount ? 'Terkunci' : 'Belum Dimulai'}</em>
                    </div>
                    <div className="actions group-actions icon-action-row">
                      {isTimerLive ? <IconButton icon="■" label="Nonaktifkan" className="danger" onClick={() => setGroupTimer(group.id, false)} /> : <IconButton icon="▶" label="Mulai Timer" className="green" disabled={!groupHasCompleteRoles(group)} onClick={() => { setOpenGroupId(group.id); setGroupTimer(group.id, true); }} />}
                      <IconButton icon="QR" label="QR Customer" className="blue" onClick={() => openGroupQr(group)} />
                      <IconButton icon="DEL" label="Hapus" className="danger small-icon" onClick={() => { if (confirm(`Hapus ${group.title}?`)) patch((r) => ({ ...r, speedGroups: r.speedGroups.filter((g) => g.id !== group.id) })); }} />
                    </div>
                    {!groupHasCompleteRoles(group) ? <p className="notice warning-notice">Lengkapi komposisi role sebelum tombol Mulai Timer aktif.</p> : null}
                    <div className="grid grid-3">
                      <Field label="Judul Kelompok"><input value={group.title} onChange={(e) => updateGroup(group.id, { title: e.target.value })} /></Field>
                      <Field label="Mode Kelompok"><select value={group.modeLabel} onChange={(e) => {
                        const mode = e.target.value;
                        updateGroup(group.id, { modeLabel: mode, roleComposition: buildRoleComposition(mode, group.roleAssignments) });
                      }}>{GROUP_MODES.map((mode) => <option key={mode}>{mode}</option>)}</select></Field>
                      <Field label="Status Timer"><input disabled value={isTimerLive ? 'AKTIF' : 'NONAKTIF'} /></Field>
                    </div>
                    <div className="field" style={{ marginTop: 14 }}>
                      <label>Komposisi Role dari Crew</label>
                      <RoleComposer group={group} report={report} onChange={(patchGroup) => updateGroup(group.id, patchGroup)} />
                    </div>
                    {visibleTransactions.length > 1 ? (
                      <div className="transaction-floating-nav no-print" aria-label="Navigasi transaksi">
                        <button type="button" onClick={() => setTransactionIndex(group.id, activeTransactionIndex - 1, visibleTransactions.length)} disabled={activeTransactionIndex === 0} aria-label="Transaksi sebelumnya">‹</button>
                        <span>Transaksi {activeTransactionIndex + 1}/{visibleTransactions.length}</span>
                        <button type="button" onClick={() => setTransactionIndex(group.id, activeTransactionIndex + 1, visibleTransactions.length)} disabled={activeTransactionIndex >= visibleTransactions.length - 1} aria-label="Transaksi berikutnya">›</button>
                      </div>
                    ) : null}
                    <div className="transaction-list modern-transactions single-transaction-list">
                      {activeTransaction ? (() => {
                        const trx = activeTransaction;
                        const trxIndex = activeTransactionIndex;
                        return (
                          <div className="transaction-card" key={trx.id}>
                            <div className="section-header compact-header"><h4>Transaksi {trxIndex + 1}</h4><span className="actual-chip">Actual: {trx.actualTime || '-'}</span></div>
                            <div className="grid grid-2 compact-transaction-fields">
                              <Field label="Label"><input value={trx.label} onChange={(e) => updateTransaction(group, trx.id, { label: e.target.value })} /></Field>
                              <Field label="Actual Time"><input value={trx.actualTime} placeholder="00:00" onChange={(e) => updateTransaction(group, trx.id, { actualTime: e.target.value })} /></Field>
                              <Field label="Keterangan"><textarea value={trx.keterangan} onChange={(e) => updateTransaction(group, trx.id, { keterangan: e.target.value })} /></Field>
                              <Field label="Gap Finding">
                                <select
                                  value={trx.gapFinding === 'Learning' || trx.gapFinding === 'Non Learning' ? trx.gapFinding : ''}
                                  onChange={(e) => {
                                    const value = e.target.value;
                                    updateTransaction(group, trx.id, {
                                      gapFinding: value,
                                      correction: value === 'Learning' ? SPEED_LEARNING_CORRECTION : value === 'Non Learning' ? SPEED_NON_LEARNING_CORRECTION : trx.correction
                                    });
                                  }}
                                >
                                  <option value="">Pilih Gap Finding</option>
                                  <option value="Learning">Learning</option>
                                  <option value="Non Learning">Non Learning</option>
                                </select>
                                <textarea
                                  value={trx.gapFinding === 'Learning' || trx.gapFinding === 'Non Learning' ? '' : trx.gapFinding}
                                  placeholder="Manual / catatan tambahan"
                                  onChange={(e) => updateTransaction(group, trx.id, { gapFinding: e.target.value })}
                                />
                              </Field>
                              <Field label="Correction"><textarea value={trx.correction} onChange={(e) => updateTransaction(group, trx.id, { correction: e.target.value })} /></Field>
                            </div>
                          </div>
                        );
                      })() : <p className="muted">Belum ada transaksi.</p>}
                    </div>
                  </div>
                );
              })()}
            </div>
          </section>
        ) : null}

        {visible('summary') ? (
          <section className="card section-card" id="summary">
            <div className="section-header">
              <div>
                <h2 className="section-title">Section 6 - Summary</h2>
                <p className="muted">Jenis sudah default. Isi keterangan dan koreksi saja.</p>
              </div>
              <div className="actions icon-action-row">
                <IconButton icon={report.readinessChecklistEnabled ? '✓' : '○'} label={report.readinessChecklistEnabled ? 'Checklist Aktif' : 'Aktifkan Checklist'} className={report.readinessChecklistEnabled ? 'green' : 'secondary'} onClick={() => patch((r) => ({ ...r, readinessChecklistEnabled: !r.readinessChecklistEnabled }))} />
                <IconButton icon="QR" label="QR Checklist" className="blue" onClick={openChecklistQr} />
                <Link className="icon-btn secondary" href={`/checklist/${report.audienceToken}`} target="_blank"><span>CK</span><b>Buka Checklist</b></Link>
                <Link className="icon-btn green" href={`/facilitator/${report.id}/checklist`}><span>SET</span><b>Setting Checklist</b></Link>
              </div>
            </div>
            <div className="readiness-dashboard-card">
              <div>
                <p className="eyebrow">Checklist Kesiapan NSO Store</p>
                <h3>Link khusus store untuk pengecekan preparation</h3>
                <p className="muted">Data checklist dari halaman store otomatis masuk ke keterangan Summary sesuai area. Link bisa diaktif/nonaktifkan dari tombol di kanan.</p>
              </div>
              <div className="readiness-issue-box">
                {makeReadinessIssueSummary(report.readinessChecklist ?? []).length ? (
                  makeReadinessIssueSummary(report.readinessChecklist ?? []).slice(0, 8).map((line) => <span key={line}>{line}</span>)
                ) : <span>Semua item checklist sudah OK / belum ada gap.</span>}
              </div>
            </div>
            <div className="summary-card-list">
              {report.summaryItems.map((item) => (
                <div className="summary-edit-card" key={item.id}>
                  <h3>{item.jenis}</h3>
                  <Field label="Keterangan">
                    <RichTextarea
                      value={item.keterangan}
                      onChange={(value) => patch((r) => ({
                        ...r,
                        summaryItems: r.summaryItems.map((x) => x.id === item.id ? {
                          ...x,
                          keterangan: value,
                          koreksi: hasMeaningfulText(value) ? SUMMARY_AUTO_CORRECTION : x.koreksi
                        } : x)
                      }))}
                    />
                  </Field>
                  <Field label="Koreksi">
                    <RichTextarea value={item.koreksi} onChange={(value) => patch((r) => ({ ...r, summaryItems: r.summaryItems.map((x) => x.id === item.id ? { ...x, koreksi: value } : x) }))} />
                  </Field>
                </div>
              ))}
            </div>
          </section>
        ) : null}

        {visible('leftover') ? (
          <section className="card section-card" id="leftover">
            <div className="section-header">
              <div>
                <h2 className="section-title">Section Sisa Produk</h2>
                <p className="muted">Fasilitator dapat input manual atau aktifkan link/QR agar crew store mengisi sisa produk.</p>
              </div>
              <div className="actions icon-action-row">
                <IconButton icon={report.leftoverInputEnabled ? '✓' : '○'} label={report.leftoverInputEnabled ? 'Link Aktif' : 'Aktifkan Link'} className={report.leftoverInputEnabled ? 'green' : 'secondary'} onClick={() => patch((r) => ({ ...r, leftoverInputEnabled: !r.leftoverInputEnabled }))} />
                <IconButton icon="QR" label="QR Sisa Produk" className="blue" onClick={openLeftoverQr} />
                <Link className="icon-btn secondary" href={`/leftover/${report.audienceToken}`} target="_blank"><span>GO</span><b>Buka Halaman</b></Link>
              </div>
            </div>
            <div className="leftover-admin-panel">
              <div className="notice">
                {report.leftoverInputEnabled ? 'Halaman input sisa produk aktif untuk crew.' : 'Halaman input sisa produk belum aktif. Crew hanya melihat pesan halaman belum diaktifkan.'}
              </div>
              <div className="actions">
                <IconButton icon="＋" label="Tambah Sisa Produk" className="green" onClick={() => {
                  const first = productMaster[0];
                  if (!first) return;
                  patch((r) => ({ ...r, leftoverProducts: [...(r.leftoverProducts ?? []), { id: uid('leftover'), product: first.name, article: first.article, category: first.category, qty: 1, source: 'facilitator', updatedAt: new Date().toISOString() }] }));
                }} />
              </div>
              <div className="leftover-product-list">
                {(report.leftoverProducts ?? []).map((item) => (
                  <div className="product-edit-row structured-product-row leftover-row" key={item.id}>
                    <ProductSelect
                      master={productMaster}
                      value={item.product}
                      onChange={(selected) => patch((r) => ({
                        ...r,
                        leftoverProducts: (r.leftoverProducts ?? []).map((line) => line.id === item.id ? { ...line, product: selected.name, article: selected.article, category: selected.category, source: 'facilitator', updatedAt: new Date().toISOString() } : line)
                      }))}
                    />
                    <input
                      aria-label="Qty sisa"
                      inputMode="numeric"
                      value={item.qty || ''}
                      onChange={(event) => {
                        const raw = event.target.value.replace(/\D/g, '');
                        patch((r) => ({
                          ...r,
                          leftoverProducts: (r.leftoverProducts ?? []).map((line) => line.id === item.id ? { ...line, qty: raw ? Math.max(1, Number(raw)) : 0, source: 'facilitator', updatedAt: new Date().toISOString() } : line)
                        }));
                      }}
                    />
                    <IconButton icon="DEL" label="Hapus" className="danger small-icon" onClick={() => {
                      if (!confirm('Hapus sisa produk ini?')) return;
                      patch((r) => ({ ...r, leftoverProducts: (r.leftoverProducts ?? []).filter((line) => line.id !== item.id) }));
                    }} />
                  </div>
                ))}
              </div>
            </div>
          </section>
        ) : null}

        {visible('documentation') ? <PhotoSection id="documentation" title="Section 7 - Dokumentasi Preparation & Simulasi Store" storeId={report.id} photos={report.documentationPhotos} aspect="square" onAdd={(urls) => patch((r) => ({ ...r, documentationPhotos: [...r.documentationPhotos, ...urls] }))} onDelete={(index) => patch((r) => ({ ...r, documentationPhotos: r.documentationPhotos.filter((_, i) => i !== index) }))} /> : null}
        {visible('layout') ? <PhotoSection id="layout" title="Section 8 - Layout Counter" storeId={report.id} photos={report.layoutCounterPhotos} aspect="portrait" onAdd={(urls) => patch((r) => ({ ...r, layoutCounterPhotos: [...r.layoutCounterPhotos, ...urls] }))} onDelete={(index) => patch((r) => ({ ...r, layoutCounterPhotos: r.layoutCounterPhotos.filter((_, i) => i !== index) }))} /> : null}
        {visible('planogram') ? <PhotoSection id="planogram" title="Section 9 - Display Planogram" storeId={report.id} photos={report.planogramPhotos} aspect="portrait" onAdd={(urls) => patch((r) => ({ ...r, planogramPhotos: [...r.planogramPhotos, ...urls] }))} onDelete={(index) => patch((r) => ({ ...r, planogramPhotos: r.planogramPhotos.filter((_, i) => i !== index) }))} /> : null}
      </div>
      {busyLabel ? <div className="global-loading"><span className="spinner large" />{busyLabel}</div> : null}
      {qrModal ? <QrModal title={qrModal.title} url={qrModal.url} onClose={() => setQrModal(null)} /> : null}
    </main>
  );
}

function PhotoSection({ id, title, storeId, photos, aspect, onAdd, onDelete }: { id: string; title: string; storeId: string; photos: string[]; aspect: 'portrait' | 'square'; onAdd: (urls: string[]) => void; onDelete: (index: number) => void }) {
  return (
    <section className="card section-card photo-section" id={id}>
      <div className="section-header"><h2 className="section-title">{title}</h2><ImageInput storeId={storeId} label="Upload Foto" multiple aspect={aspect} onUploaded={onAdd} /></div>
      <div className="photo-list">{photos.map((photo, index) => <div className="photo-card" key={`${photo}-${index}`}><img src={photo} alt={title} /><IconButton icon="DEL" label="Delete" className="danger small-icon" onClick={() => onDelete(index)} /></div>)}</div>
    </section>
  );
}
