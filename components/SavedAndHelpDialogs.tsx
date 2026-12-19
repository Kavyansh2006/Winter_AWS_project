import { X } from "lucide-react";
import { inbound, outgoing, type Trip } from "../rail.ts";

type SavedJourneysDialogProps = {
  dialogRef: React.RefObject<HTMLDialogElement | null>;
  saved: Trip[];
  watchActive: boolean;
  onSelect: (trip: Trip) => void;
  onRemove: (index: number) => void;
  onClose: () => void;
};

export function SavedJourneysDialog({
  dialogRef,
  saved,
  watchActive,
  onSelect,
  onRemove,
  onClose,
}: SavedJourneysDialogProps) {
  return (
    <dialog
      ref={dialogRef}
      className="modal-dialog"
      aria-labelledby="saved-dialog-title"
      onCancel={onClose}
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="modal-head">
        <h2 id="saved-dialog-title">Saved journeys</h2>
        <button
          type="button"
          className="btn btn-ghost"
          aria-label="Close"
          onClick={onClose}
        >
          <X aria-hidden="true" />
        </button>
      </div>

      <p className="card-lead">
        Saved locally on this device. Select a journey to open its demo report.
      </p>

      {!saved.length ? (
        <p className="inline-note">
          Use the Save button in Journey details on the Dashboard to bookmark a trip.
        </p>
      ) : (
        <ul className="saved-list">
          {saved.map((item, idx) => {
            const first = inbound.find((x) => x.id === item.first);
            const next = outgoing.find((x) => x.id === item.next);
            return (
              <li
                className="saved-item"
                key={`${item.first}-${item.next}-${item.date}-${idx}`}
              >
                <button
                  type="button"
                  className="saved-load"
                  disabled={watchActive}
                  onClick={() => {
                    onSelect(item);
                    onClose();
                  }}
                >
                  <strong>
                    {first?.from ?? item.first} → {next?.to ?? item.next}
                  </strong>
                  <small>
                    {item.first} → {item.next} · {item.date} · {item.mode}
                  </small>
                </button>
                <button
                  type="button"
                  className="btn btn-ghost"
                  aria-label={`Remove saved journey ${item.first} to ${item.next}`}
                  onClick={() => onRemove(idx)}
                >
                  <X aria-hidden="true" />
                </button>
              </li>
            );
          })}
        </ul>
      )}
    </dialog>
  );
}

type HelpDialogProps = {
  dialogRef: React.RefObject<HTMLDialogElement | null>;
  staleSeconds: number;
  onOpenDataStatus: () => void;
  onClose: () => void;
};

export function HelpDialog({
  dialogRef,
  staleSeconds,
  onOpenDataStatus,
  onClose,
}: HelpDialogProps) {
  return (
    <dialog
      ref={dialogRef}
      className="modal-dialog"
      aria-labelledby="help-dialog-title"
      onCancel={onClose}
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="modal-head">
        <h2 id="help-dialog-title">How FogRoute works</h2>
        <button
          type="button"
          className="btn btn-ghost"
          aria-label="Close"
          onClick={onClose}
        >
          <X aria-hidden="true" />
        </button>
      </div>
      <div className="help-copy">
        <p>
          Choose <strong>Plan journey</strong> or <strong>Edit</strong> to pick two
          connecting demo trains and adjust walking time or delays.{" "}
          <strong>Run replay</strong> cycles through fog delays, a stale reporting gap
          and recovery over roughly six minutes. Stop replay to edit.
        </p>
        <p>
          The PRD §5 baseline deducts walking time plus 3 minutes for boarding (or a
          disclosed 15-minute default when station transfer time is unknown). 0 minutes
          or less is High risk, 1–19 Medium, and 20 or more Low. Missing essential
          timing returns Insufficient data.
        </p>
        <p>
          Reports expire after {staleSeconds / 60} minutes. All trains, platform numbers
          and delays are fictional. FogRoute cannot book or modify tickets.
        </p>
        <button
          type="button"
          className="btn btn-secondary"
          onClick={() => {
            onClose();
            onOpenDataStatus();
          }}
        >
          Open Data status &amp; limitations
        </button>
      </div>
    </dialog>
  );
}
