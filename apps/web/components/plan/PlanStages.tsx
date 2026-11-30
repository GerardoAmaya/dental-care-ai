'use client';

import {
  sessionUserSchema,
  surfaceName,
  treatmentPlanSchema,
  type FindingKey,
  type TreatmentPlan,
} from '@dental/shared';
import { Button } from '@dental/ui';
import { useLocale, useTranslations } from 'next-intl';
import { type FormEvent, useCallback, useEffect, useId, useState } from 'react';
import { apiFetch } from '@/lib/api';
import { formatCents } from '@/lib/format';
import styles from './plan.module.css';

// Cada cuánto se revisa el estado mientras la ficha está a la vista: así la
// dentista ve la firma y el pago del paciente sin recargar.
const POLL_MS = 5000;

// Etapas del plan en la ficha: la dentista agrupa lo pendiente en etapas y ve
// cómo avanza cada una (propuesta, firmada, pagada, realizada).
export function PlanStages({ patientId, version }: { patientId: string; version: string }) {
  const t = useTranslations('Plan');
  const o = useTranslations('Odontogram');
  const locale = useLocale();
  const id = useId();
  const [plan, setPlan] = useState<TreatmentPlan | null>(null);
  const [canEdit, setCanEdit] = useState(false);
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [name, setName] = useState('');
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<string | null>(null);

  const load = useCallback(async () => {
    try {
      setPlan(await apiFetch(`/patients/${patientId}/plan`, treatmentPlanSchema));
    } catch {
      setMessage(t('loadError'));
    }
  }, [patientId, t]);

  useEffect(() => {
    let active = true;
    apiFetch(`/patients/${patientId}/plan`, treatmentPlanSchema)
      .then((value) => active && setPlan(value))
      .catch(() => active && setMessage(t('loadError')));
    return () => {
      active = false;
    };
  }, [patientId, t, version]);

  useEffect(() => {
    apiFetch('/auth/me', sessionUserSchema)
      .then((me) => setCanEdit(me.role !== 'assistant'))
      .catch(() => setCanEdit(false));
  }, []);

  useEffect(() => {
    const timer = setInterval(() => {
      if (document.visibilityState === 'visible') void load();
    }, POLL_MS);
    return () => clearInterval(timer);
  }, [load]);

  const where = (key: FindingKey) =>
    key.scope === 'surface'
      ? `${key.tooth} ${o(`surfaces.${surfaceName(key.tooth, key.surface)}`)}`
      : String(key.tooth);

  async function create(event: FormEvent) {
    event.preventDefault();
    if (selected.size === 0 || !name.trim()) return;
    setBusy(true);
    setMessage(null);
    try {
      setPlan(
        await apiFetch(`/patients/${patientId}/plan/stages`, treatmentPlanSchema, {
          method: 'POST',
          body: JSON.stringify({ name: name.trim(), keys: [...selected] }),
        }),
      );
      setSelected(new Set());
      setName('');
      setMessage(t('created'));
    } catch {
      setMessage(t('createError'));
    } finally {
      setBusy(false);
    }
  }

  async function withdraw(stageId: string) {
    try {
      setPlan(await apiFetch(`/plan-stages/${stageId}/withdraw`, treatmentPlanSchema, { method: 'POST' }));
      setMessage(t('withdrawn'));
    } catch {
      setMessage(t('withdrawError'));
    }
  }

  if (!plan) return null;
  const active = plan.stages.filter((stage) => stage.status !== 'withdrawn');
  const pricedUnassigned = plan.unassigned.filter((item) => item.priceCents !== null);

  return (
    <section aria-labelledby={`${id}-title`} className={styles.panel}>
      <h3 id={`${id}-title`} className={styles.panelTitle}>
        {t('title')}
      </h3>
      {active.length === 0 ? <p className={styles.muted}>{t('empty')}</p> : null}
      <ol className={styles.staffStages}>
        {active.map((stage) => (
          <li key={stage.id}>
            <div className={styles.stageHead}>
              <span className={styles.staffName}>{stage.name}</span>
              <span className={styles.chip} data-status={stage.done ? 'done' : stage.status}>
                {t(`status.${stage.done ? 'done' : stage.status}`)}
              </span>
            </div>
            <p className={styles.muted}>
              {stage.items.map((item) => `${o(`treatments.${item.treatment}`)} ${where(item.key)}`).join(', ')}
            </p>
            <p className={styles.total}>
              <span>{t('total')}</span>
              <span className={styles.money}>{formatCents(stage.totalCents, locale)}</span>
            </p>
            <div className={styles.inline}>
              {stage.consent ? (
                <a
                  className={styles.link}
                  href={`/api/v1/plan-stages/${stage.id}/consent`}
                  target="_blank"
                  rel="noopener"
                >
                  {t('consentPdf')}
                </a>
              ) : null}
              {canEdit && stage.status === 'proposed' ? (
                <Button variant="ghost" onClick={() => void withdraw(stage.id)}>
                  {t('withdraw')}
                </Button>
              ) : null}
            </div>
          </li>
        ))}
      </ol>

      {canEdit && pricedUnassigned.length > 0 ? (
        <form className={styles.builder} onSubmit={(event) => void create(event)}>
          <fieldset className={styles.fieldset}>
            <legend className={styles.label}>{t('pick')}</legend>
            {pricedUnassigned.map((item) => (
              <label key={item.key} className={styles.check}>
                <input
                  type="checkbox"
                  checked={selected.has(item.key)}
                  onChange={(event) =>
                    setSelected((current) => {
                      const next = new Set(current);
                      if (event.target.checked) next.add(item.key);
                      else next.delete(item.key);
                      return next;
                    })
                  }
                />
                <span>
                  {o(`treatments.${item.treatment}`)} {where(item.finding)}
                </span>
                <span className={styles.money}>{formatCents(item.priceCents!, locale)}</span>
              </label>
            ))}
          </fieldset>
          <label className={styles.label} htmlFor={`${id}-name`}>
            {t('name')}
          </label>
          <input
            id={`${id}-name`}
            className={styles.input}
            list={`${id}-names`}
            value={name}
            maxLength={60}
            onChange={(event) => setName(event.target.value)}
          />
          <datalist id={`${id}-names`}>
            <option value={t('suggestions.urgent')} />
            <option value={t('suggestions.restore')} />
            <option value={t('suggestions.implant')} />
          </datalist>
          <Button type="submit" variant="secondary" busy={busy} disabled={selected.size === 0 || !name.trim()}>
            {t('create', { count: selected.size })}
          </Button>
        </form>
      ) : null}

      {!plan.payments && active.some((stage) => stage.status === 'accepted') ? (
        <p className={styles.muted}>{t('noPayments')}</p>
      ) : null}
      <p className={styles.status} role="status">
        {message}
      </p>
    </section>
  );
}
