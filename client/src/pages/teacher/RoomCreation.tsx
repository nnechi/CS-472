import { useState, useEffect, useRef } from "react"
import { createRoom, deleteRoom, saveActivity, markRoomOpen, SessionEndedError } from '../../api.ts'
import { Link, useLocation, useNavigate } from "react-router-dom"
import textLogo from "../../assets/LittlePointers Logo/Text Logo.png"
import PupAvatar, { isPupId } from "../../components/chat/PupAvatar"


import useAuth from "../../hooks/useAuth.tsx"
import { socket } from "../../socket"
import { Participant, RoomClosedReason } from "../../types"
import usePageTitle from "../../hooks/usePageTitle"
import { MAIN_CONTENT_ID } from "../../components/SkipLink"

// True when the person has asked their system for less motion.
const prefersReducedMotion = () => window.matchMedia("(prefers-reduced-motion: reduce)").matches

// Later this can POST /api/rooms so codes are unique and persisted.
export default function RoomCreation() {
    usePageTitle("Create a Room")
    const navigate = useNavigate()

    // "Start Room" on an activity sends its id here so it starts out the activity is already chosen
    const location = useLocation()
    const startingActivityId : string = location.state?.activityId ?? ""; // activityId of the activity chosen

    const { auth } = useAuth();
    const [code, setCode] = useState("");
    // True while a create request is in flight. New code / Start Room are
    // disabled meanwhile, so the teacher can't open a code that's about to be
    // replaced (and deleted).
    const [busy, setBusy] = useState(true);
    const [codeError, setCodeError] = useState<Error | null>(null);

    const [saving, setSaving] = useState(false);
    const [participants, setParticipants] = useState<Participant[]>([]);
    // False once the panel unmounts, so a late response can clean up after itself.
    const mounted = useRef(false);
    // Cycles 0, 1, 2, 3 dots for the animated "Waiting for students" text. It runs for
    // 5 seconds, then rests on "...": animation that keeps going needs a pause control
    // (WCAG 2.2.2). With reduced motion turned on it doesn't animate at all.
    const [dots, setDots] = useState(() => (prefersReducedMotion() ? 3 : 0));

    useEffect(() => {
        if (prefersReducedMotion()) return;
        const id = setInterval(() => setDots((d) => (d + 1) % 4), 500);
        const stop = setTimeout(() => {
            clearInterval(id);
            setDots(3);
        }, 5000);
        return () => {
            clearInterval(id);
            clearTimeout(stop);
        };
    }, []);


 // request code from the backend for the current room.
    async function requestCode() : Promise<string>{
        if (!auth){
            return ""; // no user found.
        }
        return createRoom(auth.user.id);
    }


    function discardCode(code : string){
        if (auth && code) deleteRoom(code, auth.user.id).catch(console.error);
    }


    //render this once before component shows.
    useEffect( () => {
        let cancelled = false;
        requestCode().then((newCode) => {
            if (cancelled) discardCode(newCode);
            else setCode(newCode);
        }).catch((error: unknown) => {
            if (!cancelled) setCodeError(error instanceof Error ? error : new Error("Could not create a room."));
        }).finally(() => {
            if (!cancelled) setBusy(false);
        });

    return  () => { cancelled = true; }
}, []);

    // Link the chosen activity to the room code in the background, as soon as
    // both exist and again whenever either changes. Start Room saves it once
    // more, so a failure here only gets logged.
    useEffect(() => {
        // If no user logged in or no room or no activity ID then do nothing
        if (!auth || !code || !startingActivityId) return;

        // API call to saveActivity to bind the room to the activity using the activity Id
        saveActivity(code, startingActivityId).catch(console.error);
    }, [auth?.user.id, code, startingActivityId]);

    useEffect(() => {
        if (!auth || !code) return;

        const onParticipants = (list: Participant[]) => setParticipants(list);
        const onRoomClosed = (reason?: RoomClosedReason) => {
            if (reason !== "activity-deleted") return;
            window.alert("This activity was deleted, so this room has ended.");
            navigate("/dashboard", { replace: true });
        };

        socket.on("participants", onParticipants);
        socket.on("room closed", onRoomClosed);
        socket.connect();
        socket.emit("join", { username: auth.user.name, role: "teacher", room: code });

        return () => {
            socket.off("participants", onParticipants);
            socket.off("room closed", onRoomClosed);
            socket.disconnect();
            setParticipants([]);
        };
    }, [code, auth?.user.id]);

    useEffect(() => {
        mounted.current = true;
        return () => { mounted.current = false; };
    }, []);

    async function createNewCode(){
        if (busy) return;
        setBusy(true);
        const oldCode = code;
        setCodeError(null);
        try {
            const newCode = await requestCode();
            if (!mounted.current) { discardCode(newCode); return; }
            if (!newCode) return;
            setCode(newCode);
            discardCode(oldCode);
        } catch (error) {
            if (mounted.current) setCodeError(error instanceof Error ? error : new Error("Could not create a room."));
        } finally {
            if (mounted.current) setBusy(false);
        }
    }

    // Navigate into the room
    async function openRoom(){
        if (!auth || !startingActivityId || saving) return;
        setSaving(true);
        try {
            await saveActivity(code, startingActivityId);
            await markRoomOpen(code, startingActivityId);
            navigate(`/rooms/${code}`);
        } catch (e) {
            window.alert(`Could not open the room. ${e instanceof Error ? e.message : ""}`.trim());
            setSaving(false);
        }
    }

    function close(){
        discardCode(code);
        navigate("/dashboard")
    }

    // The list of students who have joined. Shown inside the Participants section, under its heading.
    const studentRoster = (
        <ul className="mt-4 flex flex-wrap justify-center gap-2">
            {participants.map((p) => (
                <li key={p.id} className="flex items-center gap-3 rounded-lg bg-white px-3 py-2 text-brand shadow-sm">
                    {isPupId(p.pup) ? (
                        <PupAvatar pup={p.pup} size={40} />
                    ) : (
                        <span
                            aria-hidden="true"
                            className="flex h-10 w-10 flex-shrink-0 items-center justify-center rounded-full bg-brand text-base font-bold text-white"
                        >
                            {p.username.trim().charAt(0).toUpperCase() || "?"}
                        </span>
                    )}
                    <span className="truncate text-2xl">{p.username}</span>
                </li>
            ))}
        </ul>
    )

    return (
        // A full-screen lobby only when the window is at least 36rem tall. In a shorter
        // window (zoomed in, a phone on its side) the page grows and scrolls instead, so
        // nothing below the join card is cut off. overflow-x-clip stops the full-width
        // strip from adding a sideways scroll.
        <div className="relative flex min-h-svh flex-col overflow-x-clip text-brand [@media(min-height:36rem)]:h-svh [@media(min-height:36rem)]:overflow-hidden">
            {/* Close button in the corner, out of the way of the content. */}
            <button
                type="button"
                className="absolute right-2 top-2 z-10 rounded-lg px-2 text-4xl leading-none text-brand cursor-pointer hover:bg-white/60"
                aria-label="Close create a room"
                title="Close"
                onClick={close}
            >
                ×
            </button>

            <main id={MAIN_CONTENT_ID} className="flex min-h-0 flex-1 flex-col focus:outline-none">
            {/* The page has no visible title, so screen readers get one here. */}
            <h1 className="sr-only">Create a Room</h1>

            {/* Top area on the light page background: logo and the join card. */}
            <div className="flex shrink-0 flex-col items-center bg-[#fafaf7] px-6 pb-6 pt-4 md:pt-6">
                <div className="flex w-full max-w-lg flex-col gap-3">
                    {/* Same LittlePointers logo as the login and sign-up pages. Clicking it goes back to the dashboard. */}
                    <Link to="/dashboard" className="self-center" aria-label="LittlePointers dashboard">
                        <img src={textLogo} alt="LittlePointers" className="h-16" />
                    </Link>

                    {/* Join card: the code the teacher shares with students. */}
                    <div className="relative pr-24 md:pr-0">
                    <section className="flex flex-col items-center gap-4 rounded-xl border-2 border-brand bg-white p-6 text-center shadow-sm">
                        {/* Label and code sit side by side. */}
                        <div className="flex flex-wrap items-center justify-center gap-x-4 gap-y-2">
                            <p className="text-lg font-semibold uppercase tracking-wide text-brand/70">Join with Room Code</p>
                            <p className="text-5xl font-bold tracking-widest text-brand" aria-live="polite">{code}</p>
                        </div>

                        {codeError && (
                            <p role="alert" className="text-sm text-red-700">
                                {codeError instanceof SessionEndedError ? (
                                    <>Creating a room requires a teacher session. <Link className="underline" to="/login" state={{ from: location }}>Sign in</Link> and try again.</>
                                ) : codeError.message}
                            </p>
                        )}
                    </section>
                    {/* Start Room sits directly above New Code, both beside the join card at the far right of the screen. */}
                    <div className="absolute bottom-0 right-[calc(50%-50vw+0.5rem)] sm:right-[calc(50%-50vw+1.5rem)] flex flex-col gap-3">
                        <button
                            type="button"
                            className="inline-flex w-24 flex-col items-center justify-center gap-1 rounded-xl border-2 border-brand bg-brand px-2 py-2 text-sm font-semibold tracking-wide text-white lg:w-40 lg:flex-row lg:gap-2 lg:px-4 lg:py-3 lg:text-base cursor-pointer hover:bg-brand-light hover:text-brand disabled:cursor-not-allowed disabled:opacity-50"
                            disabled={!code || busy || saving || !startingActivityId}
                            onClick={openRoom}
                        >
                            {/* Play icon before Start Room. */}
                            <svg aria-hidden="true" viewBox="0 0 24 24" className="h-6 w-6" fill="currentColor">
                                <path d="M8 5v14l11-7z" />
                            </svg>
                            <span>{saving ? "Opening..." : "Start Room"}</span>
                        </button>
                        <button
                            type="button"
                            className="flex w-24 flex-col items-center justify-center gap-1 rounded-xl border-2 border-brand bg-white px-2 py-2 text-sm font-semibold tracking-wide text-brand md:flex-col lg:w-40 lg:flex-row lg:gap-2 lg:px-4 lg:py-3 lg:text-base cursor-pointer hover:bg-brand-light disabled:cursor-not-allowed disabled:opacity-50"
                            disabled={busy}
                            onClick={() => createNewCode()}
                        >
                            {/* Refresh icon before New Code. */}
                            <svg aria-hidden="true" viewBox="0 0 24 24" className="h-5 w-5" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                                <path d="M21 12a9 9 0 1 1-3-6.7" />
                                <path d="M21 4v5h-5" />
                            </svg>
                            <span>New Code</span>
                        </button>
                    </div>
                    </div>
                </div>
            </div>

            {/* Thin bar that separates the light area above from the darker area below. */}
            <div className="h-1 w-full bg-[#bdd8da]" aria-hidden="true" />

            {/* Everything below the bar sits on a darker background than the area above it. */}
            <div className="flex min-h-0 flex-1 flex-col items-center bg-brand-light px-6 pb-10 pt-8">
                {/* Header row: count badge on the left, Participants heading in the middle, Start Room on the right. */}
                <div className="grid w-full grid-cols-[minmax(0,1fr)_minmax(0,3fr)_minmax(0,1fr)] items-start gap-3 lg:grid-cols-[1fr_minmax(0,36rem)_1fr] xl:grid-cols-[1fr_minmax(0,48rem)_1fr] lg:gap-6">
                    {/* Count badge: top left of the row. */}
                    <div className="justify-self-start self-start col-start-1 row-start-1">
                        <span className="flex items-center gap-2 rounded-full border-2 border-brand bg-white px-3 py-1 text-sm font-semibold text-brand shadow-sm" aria-live="polite">
                            <svg aria-hidden="true" viewBox="0 0 24 24" className="h-5 w-5" fill="currentColor">
                                <circle cx="12" cy="8" r="4" />
                                <path d="M4 21c0-4.4 3.6-7 8-7s8 2.6 8 7z" />
                            </svg>
                            {participants.length}
                            <span className="sr-only">joined</span>
                        </span>
                    </div>

                    {/* Participants: heading at the top center, live roster below. */}
                    <section
                        className="w-full min-w-0 col-start-2 row-start-1 -mt-4"
                        aria-labelledby="participants-heading"
                    >
                        <h2 id="participants-heading" className="text-center text-4xl font-bold tracking-wide text-brand">Participants</h2>
                    </section>

                    {/* Actions: Start Room is the main step, New Code makes a fresh code. Top right, level with the heading. */}
                    <div className="relative left-2 flex flex-col items-end gap-3 sm:left-0 col-start-3 row-start-1 self-start">
                        {!startingActivityId && (
                            <p className="text-right text-sm text-brand">Pick an activity to open the room.</p>
                        )}
                    </div>

                </div>

                {/* Main area: student names, or the waiting strip pinned to the bottom of the page. */}
                <div className="flex min-h-0 w-full flex-1 flex-col">
                {participants.length > 0 && (
                    <div className="mt-4 min-h-0 w-full flex-1 overflow-y-auto">{studentRoster}</div>
                )}

                {/* Waiting message at the bottom left of the page, with an accent bar above it spanning the full page width. */}
                {participants.length === 0 && (
                    <div className="relative -mb-10 mt-auto ml-[calc(50%-50vw)] w-screen bg-[#ccc9f7]">
                        {/* Same thin separator bar, between the dark gray area and this blue strip. */}
                        <div className="h-1 w-full bg-[#bdd8da]" aria-hidden="true" />
                        <p className="pb-4 pl-8 pr-4 pt-4 text-left text-2xl text-brand/70">
                            {/* Info icon before the waiting text. */}
                            <svg aria-hidden="true" viewBox="0 0 24 24" className="mr-2 inline-block h-8 w-8 align-text-bottom" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round">
                                <circle cx="12" cy="12" r="10" />
                                <path d="M12 16v-5M12 8h.01" />
                            </svg>
                            Waiting for students
                            {/* Fixed-width box so the text doesn't shift as the dots change. */}
                            <span className="inline-block w-6 text-left" aria-hidden="true">{".".repeat(dots)}</span>
                        </p>
                    </div>
                )}
                </div>
            </div>
            </main>
        </div>
    )
}
