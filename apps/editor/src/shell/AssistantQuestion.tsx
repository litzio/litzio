import { useLayoutEffect, useRef, useState, type RefObject } from "react";
import type { AssistantQuestionRecord, AssistantUserInput, AssistantUserInputAnswers } from "../../shared/assistant.ts";
import { Button } from "../components/ui/button.tsx";
import { Input } from "../components/ui/input.tsx";
import { Tooltip, TooltipContent, TooltipTrigger } from "../components/ui/tooltip.tsx";
import { i18n } from "../i18n.ts";

function approvalLabel(value: string) {
  const label = value.replace(/^\d+\. /, "");
  return i18n.t(label === "Allow once" ? "Allow" : label, { defaultValue: label });
}

export function AssistantQuestion({ question, disabled, awaitingTurn, composer, submit }: {
  question: AssistantUserInput;
  disabled?: boolean;
  /** The provider takes the answer only after its running response ends; the answer can be prepared meanwhile. */
  awaitingTurn?: boolean;
  composer?: RefObject<HTMLTextAreaElement | null>;
  submit?(answers: AssistantUserInputAnswers, control: HTMLElement | null): Promise<void>;
}) {
  const [values, setValues] = useState(() => new Map<string, string>());
  const [other, setOther] = useState(() => new Map<string, boolean>());
  const [sending, setSending] = useState(false);
  const lock = useRef(false);
  const record = "status" in question ? question as AssistantQuestionRecord : undefined;
  const status = record?.status ?? "pending";
  const waiting = status === "pending";
  const approval = record?.approval === true;
  const form = useRef<HTMLFormElement>(null);
  const restoreFocus = (element: HTMLFormElement | null) => {
    if (element?.contains(element.ownerDocument.activeElement)) composer?.current?.focus({ preventScroll: true });
  };
  useLayoutEffect(() => {
    const element = form.current;
    // A provider update can remove the form while the reader is still using it.
    return () => restoreFocus(element);
  }, [composer, waiting]);
  const send = (answers: AssistantUserInputAnswers, control: HTMLElement | null) => {
    if (!waiting || lock.current || disabled || awaitingTurn || !submit) return;
    // Move before disabling the focused control. Keep the transcript's reading position.
    restoreFocus(form.current);
    lock.current = true; setSending(true);
    void submit(answers, control).finally(() => { lock.current = false; setSending(false); });
  };
  const submitButton = <Button type="submit" size="sm" disabled={disabled || sending || awaitingTurn || !question.questions.every(q => values.get(q.id)?.trim())}>{i18n.t("Submit answers")}</Button>;
  return <form ref={form} className="assistant-question" data-testid="assistant-question" data-question-status={status} data-question-request={JSON.stringify([question.turnId, typeof question.requestId, question.requestId])} onSubmit={event => {
    event.preventDefault();
    if (!waiting || lock.current || disabled || awaitingTurn || !question.questions.every(q => values.get(q.id)?.trim())) return;
    send(Object.fromEntries(question.questions.map(q => [q.id, { answers: [values.get(q.id)!] }])), (event.nativeEvent as SubmitEvent).submitter);
  }}>
    {question.questions.map(q => <fieldset key={q.id} disabled={disabled || sending}>
      <legend className="type-item-name">{q.header ? i18n.t(q.header, { defaultValue: q.header }) : q.question}</legend>{q.header ? <p>{q.question}</p> : null}

      {!waiting ? record?.answers?.[q.id] && <p className="assistant-question-answer">{record.answers[q.id].answers.map(value => approval ? approvalLabel(value) : value).join(" · ")}</p> : approval ? <div className="assistant-approval-actions">
        {q.options?.map((option, index) => {
          return <Button key={index} type="button" size="sm" variant={index === 0 ? "default" : "outline"} disabled={disabled || sending}
            title={option.description || undefined} onClick={event => send({ [q.id]: { answers: [option.label] } }, event.currentTarget)}>
            {approvalLabel(option.label)}
          </Button>;
        })}
      </div> : <>
      {q.options?.map((option, index) => <label className="assistant-question-option" key={index}>
        <input type="radio" name={q.id} checked={!other.get(q.id) && values.get(q.id) === option.label} onChange={() => { setOther(previous => new Map(previous).set(q.id, false)); setValues(previous => new Map(previous).set(q.id, option.label)); }} />
        <span><span>{i18n.t(option.label, { defaultValue: option.label })}</span><small className="type-helper">{option.description}</small></span>
      </label>)}
      {q.isOther && !!q.options?.length ? <label className="assistant-question-option"><input type="radio" name={q.id} checked={!!other.get(q.id)} onChange={() => { setOther(previous => new Map(previous).set(q.id, true)); setValues(previous => new Map(previous).set(q.id, "")); }} />{i18n.t("Write another answer")}</label> : null}
      {!q.options?.length || other.get(q.id) ? <label>{i18n.t("Your answer")}<Input className="assistant-question-input" type={q.isSecret ? "password" : "text"} autoComplete="off" value={values.get(q.id) ?? ""} onChange={event => setValues(previous => new Map(previous).set(q.id, event.target.value))} /></label> : null}
      </>}
    </fieldset>)}
    {waiting ? !approval && (awaitingTurn ? <Tooltip><TooltipTrigger render={<span tabIndex={0} className="assistant-question-submit" />}>{submitButton}</TooltipTrigger>
      <TooltipContent side="bottom">{i18n.t("You can submit after the current response ends.")}</TooltipContent></Tooltip> : submitButton)
      : <p role="status">{i18n.t(status === "answered" ? "Answered" : status === "expired" ? "Response ended" : status === "sending" ? "Sending…" : "Answer delivery needs confirmation")}</p>}
    {record?.error ? <p role="alert">{i18n.t(record.error, { defaultValue: record.error })}</p> : null}
  </form>;
}
