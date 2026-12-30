import { useTranslations } from "next-intl";
import type { WitnessState } from "@/types/case";
import type { Player } from "@/types/player";

/** After the reveal: the right answers next to the group's, and every statement with who told it. */
export function WitnessReveal({ state, players }: { state: WitnessState; players: Player[] }) {
  const t = useTranslations("Witness");
  const last = state.tries[state.tries.length - 1];

  return (
    <>
      <section className="rounded-[10px] border-2 border-border bg-bg-secondary px-6 py-5 sm:px-8">
        <h3 className="font-display text-xl uppercase">{t("answers")}</h3>
        <ol className="mt-3 flex flex-col gap-4">
          {state.questions.map((question, index) => {
            const given = last?.[index];
            const right = question.correct !== null && given === question.correct;
            return (
              <li key={question.position} className="text-base leading-snug">
                <p className="text-text-secondary">{question.prompt}</p>
                <p className="mt-1 font-bold">{question.correct !== null && question.options[question.correct]}</p>
                {given !== undefined && !right && (
                  <p className="mt-1 text-sm text-danger">{t("youSaid", { answer: question.options[given] })}</p>
                )}
              </li>
            );
          })}
        </ol>
      </section>
      <section className="rounded-[10px] border-2 border-border bg-bg-secondary px-6 py-5 sm:px-8">
        <h3 className="font-display text-xl uppercase">{t("allStatements")}</h3>
        <ul className="mt-3 flex flex-col gap-4">
          {state.statements.map((statement) => (
            <li key={statement.position} className="border-l-4 border-text-primary pl-3.5 text-base leading-snug">
              <p className="text-sm font-extrabold text-text-secondary">
                {statement.role} ({statement.holders.map((id) => players.find((p) => p.id === id)?.name ?? "?").join(", ")})
              </p>
              <p className="mt-0.5">“{statement.text}”</p>
            </li>
          ))}
        </ul>
      </section>
    </>
  );
}
