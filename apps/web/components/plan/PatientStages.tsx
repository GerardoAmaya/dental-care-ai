'use client';

import {
  checkoutSchema,
  patientPlanSchema,
  surfaceName,
  type PatientPlan,
  type PlanItem,
  type PlanStage,
} from '@dental/shared';
import { Button } from '@dental/ui';
import { useLocale, useTranslations } from 'next-intl';
import { type FormEvent, useCallback, useEffect, useId, useRef, useState } from 'react';
import { ApiRequestError, apiFetch } from '@/lib/api';
import { formatCents } from '@/lib/format';
import { SignaturePad, type SignaturePadHandle } from './SignaturePad';
import styles from './plan.module.css';

// Etapas del plan vistas por el paciente: lee el consentimiento de cada una,
// firma y paga. La firma y el pago los valida la API; aquí solo se guía.
export function PatientStages({ returned }: { returned: 'ok' | 'cancelled' | null }) {
  const t = useTranslations('PatientPlan');
  const o = useTranslations('Odontogram');
  const locale = useLocale();
  const [plan, setPlan] = useState<PatientPlan | null>(null);
  const [signing, setSigning] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(
    returned === 'ok' ? t('paidReturn') : returned === 'cancelled' ? t('cancelledReturn') : null,
  );
  const [paying, setPaying] = useState<string | null>(null);
  // Un intento de pago por etapa: repetir el clic no crea otro cobro.
  const attempts = useRef(new Map<string, string>());

  const load = useCallback(async () => {
    try {
      // Al volver de pagar, la API además pregunta a Stripe por el cobro.
      setPlan(await apiFetch(returned === 'ok' ? '/public/plan?pago=ok' : '/public/plan', patientPlanSchema));
    } catch {
      setMessage(t('loadError'));
    }
  }, [t, returned]);

  useEffect(() => {
    let active = true;
    apiFetch('/public/plan', patientPlanSchema)
      .then((value) => active && setPlan(value))
      .catch(() => active && setMessage(t('loadError')));
    return () => {
      active = false;
    };
  }, [t]);

  // Al volver de pagar, la confirmación llega por webhook: se consulta unos
  // segundos hasta verla.
  useEffect(() => {
    if (returned !== 'ok') return;
    let tries = 0;
    const timer = setInterval(() => {
      tries += 1;
      void load();
      if (tries >= 10) clearInterval(timer);
    }, 3000);
    return () => clearInterval(timer);
  }, [returned, load]);

  async function pay(stage: PlanStage) {
    setPaying(stage.id);
    setMessage(null);
    let key = attempts.current.get(stage.id);
    if (!key) {
      key = crypto.randomUUID();
      attempts.current.set(stage.id, key);
    }
    try {
      const checkout = await apiFetch(`/public/plan-stages/${stage.id}/checkout`, checkoutSchema, {
        method: 'POST',
        body: JSON.stringify({ idempotencyKey: key, locale }),
      });
      if (checkout.url) {
        window.location.assign(checkout.url);
        return;
      }
      await load();
      setMessage(t('paid'));
    } catch (caught) {
      setMessage(caught instanceof ApiRequestError && caught.status === 410 ? t('expired') : t('payError'));
    }
    setPaying(null);
  }

  const where = (item: PlanItem) =>
    item.key.scope === 'surface'
      ? `${t('on', { tooth: item.key.tooth })}, ${o(`surfaces.${surfaceName(item.key.tooth, item.key.surface)}`)}`
      : t('on', { tooth: item.key.tooth });

  if (!plan || plan.stages.length === 0) {
    return message ? (
      <p className={styles.status} role="status">
        {message}
      </p>
    ) : null;
  }

  return (
    <section aria-labelledby="stages-title" className={styles.patientStages}>
      <h2 id="stages-title" className={styles.title}>
        {t('title')}
      </h2>
      <p className={styles.lead}>{t('lead')}</p>
      <p className={styles.status} role="status">
        {message}
      </p>
      <ol className={styles.stageList}>
        {plan.stages.map((stage, index) => (
          <li key={stage.id} className={styles.stage} data-status={stage.status}>
            <div className={styles.stageHead}>
              <h3 className={styles.stageName}>{t('stageName', { number: index + 1, name: stage.name })}</h3>
              <span className={styles.chip} data-status={stage.done ? 'done' : stage.status}>
                {t(`status.${stage.done ? 'done' : stage.status}`)}
              </span>
            </div>
            <ul className={styles.items}>
              {stage.items.map((item) => (
                <li key={item.id}>
                  <span>
                    {o(`treatments.${item.treatment}`)}, {where(item)}
                  </span>
                  <span className={styles.money}>{formatCents(item.priceCents, locale)}</span>
                </li>
              ))}
            </ul>
            <p className={styles.total}>
              <span>{t('stageTotal')}</span>
              <span className={styles.money}>{formatCents(stage.totalCents, locale)}</span>
            </p>

            {stage.status === 'proposed' ? (
              signing === stage.id ? (
                <ConsentForm
                  stage={stage}
                  onCancel={() => setSigning(null)}
                  onSigned={(next) => {
                    setPlan(next);
                    setSigning(null);
                    setMessage(t('signed'));
                  }}
                />
              ) : (
                <div className={styles.actions}>
                  <Button variant="primary" onClick={() => setSigning(stage.id)}>
                    {t('review')}
                  </Button>
                </div>
              )
            ) : null}

            {stage.consent ? (
              <p className={styles.note}>
                {t('signedBy', { name: stage.consent.signerName })}{' '}
                <a
                  className={styles.link}
                  href={`/api/v1/public/plan-stages/${stage.id}/consent`}
                  target="_blank"
                  rel="noopener"
                >
                  {t('consentPdf')}
                </a>
              </p>
            ) : null}

            {stage.status === 'accepted' ? (
              plan.payments ? (
                <div className={styles.actions}>
                  <Button variant="primary" busy={paying === stage.id} onClick={() => void pay(stage)}>
                    {t('pay', { amount: formatCents(stage.totalCents, locale) })}
                  </Button>
                </div>
              ) : (
                <p className={styles.note}>{t('payAtClinic')}</p>
              )
            ) : null}
          </li>
        ))}
      </ol>
    </section>
  );
}

function ConsentForm({
  stage,
  onCancel,
  onSigned,
}: {
  stage: PlanStage;
  onCancel: () => void;
  onSigned: (plan: PatientPlan) => void;
}) {
  const t = useTranslations('PatientPlan');
  const locale = useLocale();
  const id = useId();
  const pad = useRef<SignaturePadHandle>(null);
  const [name, setName] = useState('');
  const [accept, setAccept] = useState(false);
  const [drawn, setDrawn] = useState(false);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);

  async function submit(event: FormEvent) {
    event.preventDefault();
    const signature = pad.current?.toPng();
    if (!signature) {
      setProblem(t('needSignature'));
      return;
    }
    setBusy(true);
    setProblem(null);
    try {
      onSigned(
        await apiFetch(`/public/plan-stages/${stage.id}/consent`, patientPlanSchema, {
          method: 'POST',
          body: JSON.stringify({ signerName: name.trim(), signature, accept: true, locale }),
        }),
      );
    } catch (caught) {
      setProblem(caught instanceof ApiRequestError && caught.status === 410 ? t('expired') : t('signError'));
      setBusy(false);
    }
  }

  return (
    <form className={styles.consent} onSubmit={(event) => void submit(event)} aria-labelledby={`${id}-title`}>
      <h4 id={`${id}-title`} className={styles.consentTitle}>
        {t('consentTitle')}
      </h4>
      <div className={styles.consentText}>
        <p>{t('consent1')}</p>
        <p>{t('consent2')}</p>
        <p>{t('consent3')}</p>
      </div>
      <label className={styles.label} htmlFor={`${id}-name`}>
        {t('name')}
      </label>
      <input
        id={`${id}-name`}
        className={styles.input}
        value={name}
        onChange={(event) => setName(event.target.value)}
        autoComplete="name"
        required
        minLength={2}
        maxLength={120}
      />
      <p id={`${id}-sign`} className={styles.label}>
        {t('signHere')}
      </p>
      <SignaturePad ref={pad} name={name} labelId={`${id}-sign`} onChange={setDrawn} />
      <label className={styles.check}>
        <input type="checkbox" checked={accept} onChange={(event) => setAccept(event.target.checked)} required />
        <span>{t('accept')}</span>
      </label>
      <p className={styles.problem} role="alert">
        {problem}
      </p>
      <div className={styles.actions}>
        <Button type="submit" variant="primary" busy={busy} disabled={!accept || !drawn || name.trim().length < 2}>
          {t('sign')}
        </Button>
        <Button variant="ghost" onClick={onCancel} disabled={busy}>
          {t('cancel')}
        </Button>
      </div>
    </form>
  );
}
