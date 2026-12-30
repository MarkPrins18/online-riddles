import { useCallback, useEffect, useReducer, useRef, useState } from "react";
import { createClient } from "@/lib/supabase/client";
import { ensureAnonymousSession } from "@/lib/supabase/authSession";
import { getRoomByCode } from "@/lib/supabase/rooms";
import { getPlayersInRoom } from "@/lib/supabase/players";
import { getRoomPuzzle } from "@/lib/supabase/puzzles";
import { getQuestionsForPuzzle } from "@/lib/supabase/questions";
import { getGuessesForPuzzle } from "@/lib/supabase/guesses";
import { getHintsForPuzzle } from "@/lib/supabase/hints";
import { getChatMessages } from "@/lib/supabase/chatMessages";
import { getChatMessageReactions } from "@/lib/supabase/chatMessageReactions";
import { getCaseLogForRoom } from "@/lib/supabase/caseLog";
import { getRoundSecret } from "@/lib/supabase/roundSecrets";
import { getRoundAccusations } from "@/lib/supabase/roundAccusations";
import { subscribeToRoom, unsubscribeFromRoom, trackPresence } from "@/lib/realtime/room-channel";
import { getErrorMessage } from "@/lib/errors";
import type { Room } from "@/types/room";
import type { RoundSecret } from "@/types/roundSecret";
import { REALTIME_SUBSCRIBE_STATES, type RealtimeChannel } from "@supabase/supabase-js";
import { gameReducer, initialGameState } from "./reducer";

export function useGameState(roomCode: string, playerId: string | null = null, locale: string = "nl") {
  const [state, dispatch] = useReducer(gameReducer, initialGameState);
  const [supabase] = useState(() => createClient());
  const currentPuzzleIdRef = useRef<string | null>(null);
  const currentRoundRef = useRef<number | null>(null);
  const currentStatusRef = useRef<Room["status"] | null>(null);
  const channelRef = useRef<RealtimeChannel | null>(null);
  const roomRef = useRef<Room | null>(null);
  useEffect(() => {
    roomRef.current = state.room;
  }, [state.room]);
  const trackedPlayerIdRef = useRef<string | null>(null);
  // Set once the channel has reached SUBSCRIBED for the first time — after
  // that, seeing SUBSCRIBED again means the socket dropped and reconnected,
  // which is the resync signal (see handleStatusChange below).
  const hasConnectedOnceRef = useRef(false);
  // Whether live updates are coming in. Starts out true: "connecting" on a
  // page that just opened isn't worth alarming anyone about.
  const [isLive, setIsLive] = useState(true);

  useEffect(() => {
    let cancelled = false;

    async function hydrate() {
      try {
        await ensureAnonymousSession(supabase);
        const room = await getRoomByCode(supabase, roomCode);
        if (cancelled) return;
        if (!room) {
          // A nonexistent/mistyped code (or a room the cleanup cron already
          // removed) previously left state.room permanently undefined here —
          // RoomLobbyClient/GamePlayClient both only render a loading spinner
          // in that case, so without this the visitor was stuck forever with
          // no way out. Surfacing it as an error instead lets the existing
          // error branch in both components show a message.
          dispatch({ type: "ERROR", payload: "Deze kamer bestaat niet (meer)." });
          return;
        }

        const players = await getPlayersInRoom(supabase, room.id);
        const puzzle = room.current_puzzle_id
          ? await getRoomPuzzle(supabase, room.id, locale)
          : null;
        const questions = room.current_puzzle_id
          ? await getQuestionsForPuzzle(supabase, room.id, room.current_puzzle_id)
          : [];
        const guesses = room.current_puzzle_id
          ? await getGuessesForPuzzle(supabase, room.id, room.current_puzzle_id)
          : [];
        const hints = room.current_puzzle_id
          ? await getHintsForPuzzle(supabase, room.id, room.current_puzzle_id)
          : [];
        const chatMessages = await getChatMessages(supabase, room.id);
        const chatReactions = await getChatMessageReactions(supabase, room.id);
        const caseLog = await getCaseLogForRoom(supabase, room.id);
        const roundSecret = room.current_puzzle_id
          ? await getRoundSecret(supabase, room.id, room.round)
          : null;
        const roundAccusations = room.current_puzzle_id
          ? await getRoundAccusations(supabase, room.id, room.round)
          : [];

        if (cancelled) return;

        currentPuzzleIdRef.current = room.current_puzzle_id;
        currentRoundRef.current = room.round;
        currentStatusRef.current = room.status;

        dispatch({
          type: "HYDRATE",
          payload: {
            room,
            players,
            puzzle: puzzle ?? undefined,
            questions,
            guesses,
            hints,
            chatMessages,
            chatReactions,
            caseLog,
            roundSecret,
            roundAccusations,
          },
        });

        // Full resync for a room whose id we already know: re-fetches
        // everything realtime could have silently missed rows for while
        // disconnected (postgres_changes only pushes events while the
        // socket is actually open — a dropped connection never replays what
        // happened during the gap). Deliberately refetches players and chat
        // too, not just the current round's puzzle/questions/guesses,
        // because *any* table's insert/update could have been the one that
        // got lost, not only questions.
        function resyncRoom(freshRoom: Room) {
          currentPuzzleIdRef.current = freshRoom.current_puzzle_id;
          currentRoundRef.current = freshRoom.round;
          currentStatusRef.current = freshRoom.status;
          Promise.all([
            getPlayersInRoom(supabase, freshRoom.id),
            freshRoom.current_puzzle_id ? getRoomPuzzle(supabase, freshRoom.id, locale) : null,
            freshRoom.current_puzzle_id
              ? getQuestionsForPuzzle(supabase, freshRoom.id, freshRoom.current_puzzle_id)
              : [],
            freshRoom.current_puzzle_id
              ? getGuessesForPuzzle(supabase, freshRoom.id, freshRoom.current_puzzle_id)
              : [],
            freshRoom.current_puzzle_id
              ? getHintsForPuzzle(supabase, freshRoom.id, freshRoom.current_puzzle_id)
              : [],
            getChatMessages(supabase, freshRoom.id),
            getChatMessageReactions(supabase, freshRoom.id),
            getCaseLogForRoom(supabase, freshRoom.id),
            freshRoom.current_puzzle_id
              ? getRoundSecret(supabase, freshRoom.id, freshRoom.round)
              : null,
            freshRoom.current_puzzle_id
              ? getRoundAccusations(supabase, freshRoom.id, freshRoom.round)
              : [],
          ])
            .then(
              ([
                freshPlayers,
                freshPuzzle,
                freshQuestions,
                freshGuesses,
                freshHints,
                freshChatMessages,
                freshChatReactions,
                freshCaseLog,
                freshRoundSecret,
                freshRoundAccusations,
              ]) => {
                dispatch({
                  type: "HYDRATE",
                  payload: {
                    room: freshRoom,
                    players: freshPlayers,
                    puzzle: freshPuzzle ?? undefined,
                    questions: freshQuestions,
                    guesses: freshGuesses,
                    hints: freshHints,
                    chatMessages: freshChatMessages,
                    chatReactions: freshChatReactions,
                    caseLog: freshCaseLog,
                    roundSecret: freshRoundSecret,
                    roundAccusations: freshRoundAccusations,
                  },
                });
              }
            )
            .catch((error) => {
              dispatch({
                type: "ERROR",
                payload: getErrorMessage(error, "Kon de kamer niet opnieuw synchroniseren."),
              });
            });
        }

        function handleRoomUpdate(updated: Room) {
          dispatch({ type: "ROOM_UPDATED", payload: updated });
          const wasPlaying = currentStatusRef.current === "playing";
          currentStatusRef.current = updated.status;

          // A new round started (host/narrator advanced to a fresh
          // puzzle) — the puzzle, questions and guesses in state are all
          // still the previous round's, since realtime only appends new
          // rows and never re-fetches. Reload all three so the new
          // narrator's solution visibility and the clues board reflect
          // the current round instead of a stale, accumulated one.
          if (updated.current_puzzle_id && updated.current_puzzle_id !== currentPuzzleIdRef.current) {
            currentPuzzleIdRef.current = updated.current_puzzle_id;
            currentRoundRef.current = updated.round;
            Promise.all([
              getRoomPuzzle(supabase, updated.id, locale),
              getQuestionsForPuzzle(supabase, updated.id, updated.current_puzzle_id),
              getGuessesForPuzzle(supabase, updated.id, updated.current_puzzle_id),
              getHintsForPuzzle(supabase, updated.id, updated.current_puzzle_id),
              getRoundSecret(supabase, updated.id, updated.round),
              getRoundAccusations(supabase, updated.id, updated.round),
            ])
              .then(
                ([newPuzzle, newQuestions, newGuesses, newHints, newRoundSecret, newRoundAccusations]) => {
                  if (newPuzzle) dispatch({ type: "PUZZLE_LOADED", payload: newPuzzle });
                  dispatch({ type: "QUESTIONS_RELOADED", payload: newQuestions });
                  dispatch({ type: "GUESSES_RELOADED", payload: newGuesses });
                  dispatch({ type: "HINTS_RELOADED", payload: newHints });
                  dispatch({ type: "ROUND_SECRET_LOADED", payload: newRoundSecret });
                  dispatch({ type: "ROUND_ACCUSATIONS_RELOADED", payload: newRoundAccusations });
                }
              )
              .catch((error) => {
                dispatch({
                  type: "ERROR",
                  payload: getErrorMessage(error, "Kon de nieuwe zaak niet laden."),
                });
              });
          } else if (wasPlaying && (updated.status === "revealed" || updated.status === "finished")) {
            // Same puzzle, but the round just closed: get_room_puzzle only
            // hands the solution to non-narrators once the room is revealed,
            // so the copy in state (fetched while playing) has none yet.
            // Without this, everyone but the Verteller saw the reveal card
            // with an empty solution.
            getRoomPuzzle(supabase, updated.id, locale)
              .then((revealedPuzzle) => {
                if (revealedPuzzle) dispatch({ type: "PUZZLE_LOADED", payload: revealedPuzzle });
              })
              .catch(() => {
                // Best-effort — a refocus/reconnect resync fetches it again.
              });
            // Snippers whispers (🤫 card) only become readable to everyone
            // at the reveal, and Realtime never delivers rows that only
            // just became visible — so refetch the questions once here.
            if (updated.game_mode === "snippers" && updated.current_puzzle_id) {
              getQuestionsForPuzzle(supabase, updated.id, updated.current_puzzle_id)
                .then((revealedQuestions) => dispatch({ type: "QUESTIONS_RELOADED", payload: revealedQuestions }))
                .catch(() => {
                  // Best-effort, same as above.
                });
            }
          }
        }

        // Once a round's accusation vote closes (revealed flips true, via
        // close_accusation_vote), every player's individual vote becomes
        // newly visible under RLS — but Realtime never retroactively
        // delivers rows that only just became visible, so this refetches
        // them explicitly instead of waiting for events that will never
        // come.
        function handleRoundSecretUpdate(secret: RoundSecret) {
          dispatch({ type: "ROUND_SECRET_RECEIVED", payload: secret });
          if (!secret.revealed) return;
          getRoundAccusations(supabase, secret.room_id, secret.round)
            .then((accusations) => {
              dispatch({ type: "ROUND_ACCUSATIONS_RELOADED", payload: accusations });
            })
            .catch((error) => {
              dispatch({
                type: "ERROR",
                payload: getErrorMessage(error, "Kon de stemmen niet laden."),
              });
            });
        }

        // Safety net #1: a realtime WebSocket connection can silently drop
        // (backgrounded tab, brief network blip) without an obvious
        // reconnect, leaving a client stuck on stale state until they
        // manually refresh. Full resync whenever the tab regains
        // focus/visibility, so a missed update self-heals instead of
        // requiring a reload.
        function handleVisibilityChange() {
          if (document.visibilityState !== "visible") return;
          getRoomByCode(supabase, roomCode)
            .then((freshRoom) => {
              if (freshRoom) resyncRoom(freshRoom);
            })
            .catch(() => {
              // Best-effort — the realtime subscription remains the
              // primary source of truth, this is only a fallback.
            });
        }
        document.addEventListener("visibilitychange", handleVisibilityChange);
        window.addEventListener("focus", handleVisibilityChange);

        // Safety net #2: catches the same silent-drop case even when the
        // tab never lost focus (a Wi-Fi blip on a foregrounded phone), and
        // whoever joined between hydrate()'s fetch and the moment rows
        // really started streaming. Normally the server says when that is;
        // if it doesn't within a few seconds, resync anyway.
        let streamingTimer: ReturnType<typeof setTimeout> | undefined;
        function resyncNow() {
          clearTimeout(streamingTimer);
          if (cancelled) return;
          getRoomByCode(supabase, roomCode)
            .then((freshRoom) => {
              if (freshRoom && !cancelled) resyncRoom(freshRoom);
            })
            .catch(() => {
              // Best-effort — same fallback rationale as handleVisibilityChange.
            });
        }
        function handleStatusChange(status: REALTIME_SUBSCRIBE_STATES) {
          clearTimeout(streamingTimer);
          if (status !== REALTIME_SUBSCRIBE_STATES.SUBSCRIBED) {
            // Leaving the page closes the channel as well; only a drop after
            // a working connection is news.
            if (!cancelled && hasConnectedOnceRef.current) setIsLive(false);
            return;
          }
          hasConnectedOnceRef.current = true;
          setIsLive(true);
          streamingTimer = setTimeout(resyncNow, 4000);
        }

        const channel = subscribeToRoom(supabase, room.id, {
          onRoomUpdate: handleRoomUpdate,
          onPlayerJoin: (player) => dispatch({ type: "PLAYER_JOINED", payload: player }),
          onPlayerUpdate: (player) => dispatch({ type: "PLAYER_UPDATED", payload: player }),
          onPlayerLeave: (playerId) => dispatch({ type: "PLAYER_LEFT", payload: { playerId } }),
          onQuestionInsert: (question) => dispatch({ type: "QUESTION_ASKED", payload: question }),
          onQuestionUpdate: (question) => dispatch({ type: "QUESTION_ANSWERED", payload: question }),
          onGuessInsert: (guess) => dispatch({ type: "GUESS_SUBMITTED", payload: guess }),
          onGuessUpdate: (guess) => dispatch({ type: "GUESS_UPDATED", payload: guess }),
          onHintInsert: (hint) => dispatch({ type: "HINT_SENT", payload: hint }),
          onChatMessageInsert: (message) => dispatch({ type: "CHAT_MESSAGE_SENT", payload: message }),
          onChatReactionInsert: (reaction) =>
            dispatch({ type: "CHAT_REACTION_ADDED", payload: reaction }),
          onChatReactionDelete: (reactionId) =>
            dispatch({ type: "CHAT_REACTION_REMOVED", payload: { reactionId } }),
          onCaseLogInsert: (entry) => dispatch({ type: "CASE_LOGGED", payload: entry }),
          onRoundSecretInsert: (secret) =>
            dispatch({ type: "ROUND_SECRET_RECEIVED", payload: secret }),
          onRoundSecretUpdate: handleRoundSecretUpdate,
          onRoundAccusationInsert: (accusation) =>
            dispatch({ type: "ROUND_ACCUSATION_RECEIVED", payload: accusation }),
          onRoundAccusationUpdate: (accusation) =>
            dispatch({ type: "ROUND_ACCUSATION_RECEIVED", payload: accusation }),
          onPresenceSync: (players) =>
            dispatch({ type: "PRESENCE_SYNCED", payload: new Set(players.map((p) => p.player_id)) }),
          onStatusChange: handleStatusChange,
          onStreaming: resyncNow,
        });
        channelRef.current = channel;

        return { channel, handleVisibilityChange };
      } catch (error) {
        if (cancelled) return;
        const message = getErrorMessage(error, "Kon geen verbinding maken met de kamer.");
        dispatch({ type: "ERROR", payload: message });
        return undefined;
      }
    }

    const setupPromise = hydrate();

    return () => {
      cancelled = true;
      setupPromise.then((setup) => {
        if (!setup) return;
        unsubscribeFromRoom(setup.channel);
        document.removeEventListener("visibilitychange", setup.handleVisibilityChange);
        window.removeEventListener("focus", setup.handleVisibilityChange);
      });
      channelRef.current = null;
      trackedPlayerIdRef.current = null;
      hasConnectedOnceRef.current = false;
    };
  }, [roomCode, supabase, locale]);

  // Announces this client's presence once its own player row is known —
  // playerId can arrive after the channel does (e.g. joining a room from
  // its lobby), so this can't just live inside hydrate(). Guarded by a ref
  // (not state) so it tracks once per player id instead of re-tracking on
  // every unrelated players-list change.
  useEffect(() => {
    if (!playerId || trackedPlayerIdRef.current === playerId) return;
    const me = state.players.find((p) => p.id === playerId);
    if (!me || !channelRef.current) return;

    trackedPlayerIdRef.current = playerId;
    trackPresence(channelRef.current, {
      player_id: playerId,
      name: me.name,
      online_at: new Date().toISOString(),
    });
  }, [playerId, state.players]);

  // The solution, and theories that were already waiting, only become readable
  // once you ARE the narrator. Taking over (or joining in as co-narrator)
  // halfway a case therefore means fetching them, not waiting for an event.
  const refreshNarratorView = useCallback(async () => {
    const room = roomRef.current;
    if (!room?.current_puzzle_id) return;
    const [puzzle, guesses] = await Promise.all([
      getRoomPuzzle(supabase, room.id, locale),
      getGuessesForPuzzle(supabase, room.id, room.current_puzzle_id),
    ]);
    if (puzzle) dispatch({ type: "PUZZLE_LOADED", payload: puzzle });
    dispatch({ type: "GUESSES_RELOADED", payload: guesses });
  }, [supabase, locale]);

  return { state, supabase, isLive, refreshNarratorView };
}
