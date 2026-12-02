import { Link, Navigate, useNavigate, useParams } from "react-router-dom"
import useAuth from "../../hooks/useAuth"
import { usePastRoom } from "../../hooks/usePastRoom"
import { normalizeRoomCode } from "../../utils/roomCode"
import { TeacherRoomView } from "./TeacherRoom"
import usePageTitle from "../../hooks/usePageTitle"

// /previous-rooms/:roomId -- a room the teacher already ended, read-only: every
// student's saved work, the group chat and the private chats. No socket is
// opened, so no student can join it.
export default function PreviousRoom() {
    const { auth } = useAuth()
    const { roomId } = useParams()
    const roomCode = normalizeRoomCode(roomId ?? "")

    // Signed out (including a session the server lost, which usePastRoom turns
    // into setAuth(null)): RequireAuth sends the user to /login with this room as
    // the place to return to, so don't redirect to the list here.
    if (!auth) return null
    if (!roomCode) return <Navigate to="/dashboard/previous-activities" replace />

    return <PreviousRoomScreen roomCode={roomCode} username={auth.user.name} />
}

function PreviousRoomScreen({ roomCode, username }: { roomCode: string; username: string }) {
    const navigate = useNavigate()
    const room = usePastRoom(roomCode)
    // The same title TeacherRoomView gives a saved room, so it holds while loading too.
    usePageTitle(`Saved room ${roomCode}`)

    if (room.status === "loading") {
        return <main className="p-8 text-brand"><p>Loading room…</p></main>
    }

    // No saved room with this code for this teacher (for example, it was deleted). Send the teacher to a
    // /dashboard URL that matches no page, so the dashboard's "*" route shows DashboardNotFound inside the menu.
    if (room.status === "missing") {
        return <Navigate to={`/dashboard/previous-activities/${encodeURIComponent(roomCode)}`} replace />
    }

    if (room.status === "error") {
        return (
            <main className="flex flex-col items-start gap-3 p-8 text-brand">
                <p role="alert">{room.errorMessage}</p>
                <Link to="/dashboard/previous-activities" className="font-semibold underline">
                    Back to previous activities
                </Link>
            </main>
        )
    }

    const ended = room.endedAt
        ? new Date(room.endedAt).toLocaleString(undefined, { dateStyle: "medium", timeStyle: "short" })
        : null

    return (
        <TeacherRoomView
            room={room}
            session={{ username, role: "teacher", room: roomCode }}
            onLeave={() => navigate("/dashboard/previous-activities")}
            statusLabel={ended ? `Ended ${ended}` : "Ended"}
        />
    )
}
