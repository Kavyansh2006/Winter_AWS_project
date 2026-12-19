import { useEffect, useState, type FormEvent } from "react";
import { ArrowRight, X } from "lucide-react";
import {
  inbound,
  outgoing,
  time,
  type Train,
  type Trip,
} from "../rail.ts";
import {
  findConnectingPairs,
  findMatchingOnward,
  getAvailableOrigins,
  getDestinationsForOrigin,
} from "../shared/routes.ts";

function TrainPicker({
  label,
  list,
  selectedId,
  onSelect,
}: {
  label: string;
  list: Train[];
  selectedId: string;
  onSelect: (id: string) => void;
}) {
  const [query, setQuery] = useState("");
  const needle = query.trim().toLowerCase();
  const matches = list.filter((train) =>
    [train.id, train.name, train.from, train.to]
      .join(" ")
      .toLowerCase()
      .includes(needle),
  );

  return (
    <div className="picker-group">
      <label className="field-label">
        {label}
        <input
          className="field-input"
          placeholder="Search train number, name or station"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
        />
      </label>
      <div className="choice-list" role="listbox" aria-label={label}>
        {matches.map((train) => {
          const isSelected = train.id === selectedId;
          return (
            <button
              type="button"
              role="option"
              aria-selected={isSelected}
              className={
                isSelected ? "choice-item is-selected" : "choice-item"
              }
              key={train.id}
              onClick={() => {
                onSelect(train.id);
                setQuery("");
              }}
            >
              <strong>
                {train.id} · {train.name}
              </strong>
              <small>
                {train.from} {time(train.start)} → {train.to} {time(train.end)}
              </small>
            </button>
          );
        })}
        {!matches.length && (
          <p className="choice-empty">
            No matching demo train. Clear the search to see available services.
          </p>
        )}
      </div>
    </div>
  );
}

type PlanJourneyDialogProps = {
  dialogRef: React.RefObject<HTMLDialogElement | null>;
  draft: Trip;
  onDraftChange: (next: Trip) => void;
  onSubmit: (trip: Trip) => string | null;
  onClose: () => void;
};

export function PlanJourneyDialog({
  dialogRef,
  draft,
  onDraftChange,
  onSubmit,
  onClose,
}: PlanJourneyDialogProps) {
  const [formError, setFormError] = useState("");
  const origins = getAvailableOrigins();
  const currentFirst = inbound.find((x) => x.id === draft.first);
  const currentNext = outgoing.find((x) => x.id === draft.next);
  const selectedOrigin = currentFirst?.from ?? origins[0] ?? "";
  const destinations = getDestinationsForOrigin(selectedOrigin);
  const selectedDest =
    currentNext?.to && destinations.includes(currentNext.to)
      ? currentNext.to
      : destinations[0] ?? "";

  const corridorPairs = findConnectingPairs(selectedOrigin, selectedDest);
  const firstOptions = [
    ...new Map(corridorPairs.map((pair) => [pair.first.id, pair.first])).values(),
  ];
  const onwardOptions = currentFirst
    ? findMatchingOnward(currentFirst).filter((t) =>
        selectedDest ? t.to === selectedDest : true,
      )
    : [];

  useEffect(() => {
    setFormError("");
  }, [draft.first, draft.next, draft.date]);

  function handleOriginChange(nextOrigin: string) {
    const nextDestinations = getDestinationsForOrigin(nextOrigin);
    const pair = findConnectingPairs(nextOrigin, nextDestinations[0])[0];
    if (!pair) return;
    onDraftChange({
      ...draft,
      first: pair.first.id,
      next: pair.next.id,
    });
  }

  function handleDestinationChange(nextDest: string) {
    const pair = findConnectingPairs(selectedOrigin, nextDest)[0];
    if (!pair) return;
    onDraftChange({
      ...draft,
      first: pair.first.id,
      next: pair.next.id,
    });
  }

  function handleSubmit(e: FormEvent) {
    e.preventDefault();
    const error = onSubmit(draft);
    if (error) {
      setFormError(error);
      return;
    }
    setFormError("");
    onClose();
  }

  return (
    <dialog
      ref={dialogRef}
      className="modal-dialog"
      aria-labelledby="plan-dialog-title"
      onCancel={onClose}
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="modal-head">
        <h2 id="plan-dialog-title">Plan journey</h2>
        <button
          type="button"
          className="btn btn-ghost"
          aria-label="Close"
          onClick={onClose}
        >
          <X aria-hidden="true" />
        </button>
      </div>

      <form onSubmit={handleSubmit} className="form-stack">
        <div className="field-row-2">
          <label className="field-label">
            Origin
            <select
              className="field-select"
              value={selectedOrigin}
              onChange={(e) => handleOriginChange(e.target.value)}
            >
              {origins.map((city) => (
                <option key={city} value={city}>
                  {city}
                </option>
              ))}
            </select>
          </label>
          <label className="field-label">
            Destination
            <select
              className="field-select"
              value={selectedDest}
              onChange={(e) => handleDestinationChange(e.target.value)}
            >
              {destinations.map((city) => (
                <option key={city} value={city}>
                  {city}
                </option>
              ))}
            </select>
          </label>
        </div>

        <label className="field-label">
          Travel date (IST)
          <input
            className="field-input"
            type="date"
            required
            value={draft.date}
            onChange={(e) => onDraftChange({ ...draft, date: e.target.value })}
          />
        </label>

        <TrainPicker
          label="First train"
          list={firstOptions.length ? firstOptions : inbound}
          selectedId={draft.first}
          onSelect={(firstId) => {
            const firstTrain = inbound.find((x) => x.id === firstId);
            const options = firstTrain
              ? findMatchingOnward(firstTrain).filter((t) =>
                  selectedDest ? t.to === selectedDest : true,
                )
              : [];
            onDraftChange({
              ...draft,
              first: firstId,
              next: options[0]?.id ?? "",
            });
          }}
        />

        <TrainPicker
          label={`Connecting train at ${currentFirst?.to ?? "interchange"}`}
          list={onwardOptions}
          selectedId={draft.next}
          onSelect={(next) => onDraftChange({ ...draft, next })}
        />

        <div className="field-row">
          {(["walk", "delay", "hold"] as const).map((key, i) => (
            <label className="field-label" key={key}>
              {["Walk", "First delay", "Next delay"][i]} (min)
              <input
                className="field-input"
                type="number"
                required
                disabled={key === "walk" && Boolean(draft.useDefaultTransfer)}
                min={i ? 0 : 1}
                max={i ? 240 : 60}
                value={draft[key]}
                onChange={(e) => {
                  const parsed = e.target.value === "" ? 0 : Number(e.target.value);
                  onDraftChange({
                    ...draft,
                    [key]: Number.isFinite(parsed) ? parsed : 0,
                    mode: i ? "Custom" : draft.mode,
                  });
                }}
              />
            </label>
          ))}
        </div>

        <label className="checkbox-label">
          <input
            type="checkbox"
            checked={Boolean(draft.useDefaultTransfer)}
            onChange={(e) =>
              onDraftChange({
                ...draft,
                useDefaultTransfer: e.target.checked,
              })
            }
          />
          <span>
            Station transfer time unknown — use disclosed default (15 min)
          </span>
        </label>

        <p className="inline-note">
          Demo times only. Custom walk times add 3 minutes for boarding.
        </p>

        {formError && (
          <div className="alert-banner" role="alert">
            <span>{formError}</span>
          </div>
        )}

        <button
          type="submit"
          className="btn btn-primary btn-block"
          disabled={!draft.next}
        >
          Check connection <ArrowRight aria-hidden="true" />
        </button>
      </form>
    </dialog>
  );
}
