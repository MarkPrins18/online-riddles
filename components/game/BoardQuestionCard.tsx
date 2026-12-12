import type { KeyboardEvent as ReactKeyboardEvent, PointerEvent as ReactPointerEvent } from "react";
import { useTranslations } from "next-intl";
import type { BoardItem } from "@/types/boardItem";
import type { Question } from "@/types/question";
import { ConnectorDot, useCardHover } from "./ConnectorDot";

function rotationFor(id: string): number {
  let hash = 0;
  for (let i = 0; i < id.length; i++) {
    hash = (hash * 31 + id.charCodeAt(i)) % 360;
  }
  return (hash % 9) - 4;
}

export function BoardQuestionCard({
  item,
  question,
  x,
  y,
  canDelete,
  connecting,
  onPointerDown,
  onConnectorPointerDown,
  onDelete,
  onKeyDown,
}: {
  item: BoardItem;
  question: Question | undefined;
  x: number;
  y: number;
  canDelete: boolean;
  connecting: boolean;
  onPointerDown: (e: ReactPointerEvent<HTMLDivElement>) => void;
  onConnectorPointerDown: (e: ReactPointerEvent<HTMLDivElement>) => void;
  onDelete: () => void;
  onKeyDown: (e: ReactKeyboardEvent<HTMLDivElement>) => void;
}) {
  const rotate = rotationFor(item.id);
  const { hoverSide, handlePointerMove, handlePointerLeave } = useCardHover();
  const t = useTranslations("BoardQuestionCard");

  const ANSWER_LABEL: Record<string, string> = {
    yes: t("answerYes"),
    no: t("answerNo"),
    irrelevant: t("answerIrrelevant"),
    custom: t("answerCustom"),
  };

  return (
    <div
      data-item-id={item.id}
      tabIndex={0}
      role="button"
      aria-label={question?.text ?? t("notFound")}
      className={`absolute w-[200px] -translate-x-1/2 -translate-y-1/2 touch-none select-none rounded-md bg-[#eae4d3] p-3 text-[#12141c] focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent ${connecting ? "ring-2 ring-accent" : ""}`}
      style={{
        left: `${x * 100}%`,
        top: `${y * 100}%`,
        transform: `rotate(${rotate}deg)`,
        // Pinned onto the board (pin-in keeps the card's own tilt).
        ["--pin-rotate" as string]: `${rotate}deg`,
        animation: "pin-in 360ms cubic-bezier(0.2, 0.9, 0.3, 1.2) backwards",
      }}
      onPointerDown={onPointerDown}
      onPointerMove={handlePointerMove}
      onPointerLeave={handlePointerLeave}
      onKeyDown={onKeyDown}
    >
      {canDelete && (
        <button
          type="button"
          onPointerDown={(e) => e.stopPropagation()}
          onClick={(e) => {
            e.stopPropagation();
            onDelete();
          }}
          className="absolute -right-2 -top-2 flex h-5 w-5 items-center justify-center rounded-full bg-black/70 text-xs text-white/80 hover:bg-black"
          aria-label={t("deleteAriaLabel")}
        >
          ×
        </button>
      )}
      <p className="text-xs font-bold text-black/60">
        {t("questionLabel")}
      </p>
      {question ? (
        <>
          <p className="mt-1 text-sm font-medium leading-snug">{question.text}</p>
          <p className="mt-3 text-sm font-extrabold text-[#3d2609]">
            {question.answer ? ANSWER_LABEL[question.answer] : "..."}
          </p>
        </>
      ) : (
        <p className="mt-1 text-xs text-black/60">{t("notFound")}</p>
      )}
      {hoverSide && <ConnectorDot side={hoverSide} onPointerDown={onConnectorPointerDown} />}
    </div>
  );
}
