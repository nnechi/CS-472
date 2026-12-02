import { browserLanguage } from "../../runner/languages";
import Editor, { OnMount } from "@monaco-editor/react";
import { useLayoutEffect, useRef } from "react";
import {
  ResizableHandle,
  ResizablePanel,
  ResizablePanelGroup,
} from "@/components/ui/resizable"
import type { RoomActivity } from "../../types"
import type { RunState } from "../../hooks/useRoomSocket"
import { bindCodeCompletions } from "./codeCompletions"
import { PlayIcon, StopIcon } from "../ActivitySVGs"
import { checkOutput, type OutputCheck } from "../../utils/outputCheck"


// A circle with a diagonal slash: shown on the Run button while it is disabled.
function CrossCircleIcon({ className = "" }: { className?: string }) {
    return (
        <svg viewBox="0 0 24 24" className={`h-5 w-5 shrink-0 ${className}`} fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
            <circle cx="12" cy="12" r="10" />
            <line x1="5.6" y1="18.4" x2="18.4" y2="5.6" />
        </svg>
    )
}

interface CodeEditorProps {
    // The current activtity being used in the room
    activity: RoomActivity | null;

    // The question the teacher picked. Students can't change it.
    currentQuestion: number;

    // The role of the user, either student or teacher
    role: "student" | "teacher";

    // The code for each question, and the latest run.
    codes?: string[];
    run?: RunState;
    // The output of each question's last finished run. Shown when the run on
    // screen isn't from this question, e.g. when showing a student's saved work.
    outputs?: (string | null)[];
    checks?: (OutputCheck | null)[];
    // Shown instead of the output placeholder when read-only, e.g. a student
    // who hasn't started yet.
    emptyMessage?: string;
    editError?: string;

    // Left out to make the editor read-only, e.g. when showing someone else's work.
    onCodeChange?: (questionIndex: number, code: string) => void;
    // Left out to hide the Run and Stop buttons.
    onRun?: (questionIndex: number, code: string) => void;
    onCancel?: () => void;
}

// What to show under the output: where the run is, or how it ended.
function runStatus(run: RunState): string | null {
    if (run.status === "running") return run.phase ?? "Running…";
    if (run.error) return run.error;
    const outcome = run.outcome;
    if (!outcome) return null;
    switch (outcome.type) {
        case "finished":
            return outcome.result.timedOut ? "Time limit exceeded"
                : outcome.result.outputLimitExceeded ? "Output limit exceeded"
                : `Exit code: ${outcome.result.exitCode ?? "unknown"}`;
        case "cancelled":
            return "Stopped.";
        case "error":
            return outcome.message;
        case "replaced":
            return null;
    }
}

// This component represents the interface for when it is a code editor activity. Has 4
// resizable quadrants - question area, code area, correct output, student output.
// Used by both student room and teacher room. It keeps no state of its own: the
// code and the run come in as props and changes go out through the callbacks,
// so it can show independent, shared, or read-only work.
export default function CodeEditor({
    activity,
    currentQuestion,
    role,
    codes = [],
    run,
    outputs = [],
    checks = [],
    emptyMessage,
    editError,
    onCodeChange,
    onRun,
    onCancel,
}: CodeEditorProps){
    const readOnly = !onCodeChange;
    const language = activity?.language === "c++" || activity?.language === "c" ? "cpp" : activity?.language;
    const canRun = !!browserLanguage(activity?.language);
    const editorRef = useRef<Parameters<OnMount>[0] | null>(null);
    const applyingSharedCode = useRef(false);
    const questionCount = activity?.questions.length ?? 0;
    const index = Math.min(currentQuestion, questionCount - 1);
    const code = codes[index] ?? "";
    const latestCode = useRef(code);

    useLayoutEffect(() => {
        latestCode.current = code;
        const editor = editorRef.current;
        const model = editor?.getModel();
        if (!editor || !model) return;
        const previous = model.getValue();
        if (previous === code) return;

        applyingSharedCode.current = true;
        try {
            if (readOnly) {
                model.setValue(code);
                return;
            }
            // Replace only the changed range so remote edits leave the local
            // selection and cursor alone when they're elsewhere in the code.
            let start = 0;
            while (start < Math.min(previous.length, code.length) && previous[start] === code[start]) start++;
            let end = previous.length;
            let newEnd = code.length;
            while (end > start && newEnd > start && previous[end - 1] === code[newEnd - 1]) {
                end--;
                newEnd--;
            }
            const from = model.getPositionAt(start);
            const to = model.getPositionAt(end);
            editor.pushUndoStop();
            editor.executeEdits("shared-code", [{
                range: {
                    startLineNumber: from.lineNumber, startColumn: from.column,
                    endLineNumber: to.lineNumber, endColumn: to.column,
                },
                text: code.slice(start, newEnd),
            }]);
            editor.pushUndoStop();
        } finally {
            applyingSharedCode.current = false;
        }
    }, [code, index, readOnly]);

    // Display a message when there is no activity currently selected or the activity has no questions
    // Realistically this shouldn't appear
    if (!activity || activity.questions.length === 0) {
        return (
        <section className="flex flex-1 flex-col p-4">
            <p className="text-gray-500">Your teacher hasn't picked an activity yet.</p>
        </section>
        );
    }

    // The current question itself, pulled from the questions array
    const question = activity.questions[index];

    // The run only belongs on screen if it was started from this question.
    const runHere = run && run.questionIndex === index ? run : undefined;
    // Run is off while its browser workers are busy; Stop is on.
    const busy = run?.status === "running";
    // Why Run is off, shown as the button's tooltip. Empty when Run can be pressed.
    const runDisabledReason = busy
        ? "Your code is running"
        : !code.trim()
            ? "Write some code to enable \"Run\""
            : !canRun
                ? (activity.language ? `Execution is not available for this activity’s language (${activity.language}).` : "The teacher needs to set a programming language for this activity.")
                : "";
    // Monaco's shortcut that switches Tab between indenting and moving focus.
    const tabFocusKeys = /Mac|iPhone|iPad|iPod/.test(navigator.userAgent) ? "Control+Shift+M" : "Ctrl+M";
    const status = runHere ? runStatus(runHere) : null;
    const output = runHere ? runHere.output : outputs[index] ?? "";
    const finished = runHere?.status === "idle" && runHere.outcome?.type === "finished" ? runHere.outcome.result : null;
    const check = runHere
        ? finished && typeof question.output === "string" ? checkOutput(finished, question.output) : null
        : checks[index] ?? null;
    const outputBox = !check ? "" : check.correct
        ? "bg-green-50 ring-2 ring-inset ring-green-600"
        : "bg-red-50 ring-2 ring-inset ring-red-600";

    // Function for Monaco editor to set editor options on mount
    const handleMount: OnMount = (editor, monaco) => {
        editorRef.current = editor;
        const model = editor.getModel();
        if (model) bindCodeCompletions(monaco, model, activity.language);
        if (editor.getValue() !== latestCode.current) {
            applyingSharedCode.current = true;
            try {
                editor.setValue(latestCode.current);
            } finally {
                applyingSharedCode.current = false;
            }
        }
        if (readOnly) return;
        // Take focus only when nothing else has it: when the room opens, or when a
        // new question replaces the editor being typed in. Changing questions never
        // pulls focus out of the chat or a header button.
        const active = document.activeElement;
        if (active && active !== document.body && active.tagName !== "MAIN") return;
        editor.setPosition({ lineNumber: 2, column: 1 });
        editor.focus();
    };

    return (
        <section className="flex min-h-0 flex-1 flex-col gap-4 overflow-y-auto p-4">
            {/* The question number on the left, Run (and Stop while busy) on the right. */}
            <div className="flex flex-wrap items-center justify-between gap-3">
                <h2 className="text-xl font-semibold">
                    Question {index + 1} of {activity.questions.length}
                </h2>

                {onRun && (
                    <div className="flex flex-wrap items-center gap-3">
                        {busy && onCancel && (
                            <button type="button" onClick={onCancel}
                                className="inline-flex items-center gap-2 cursor-pointer rounded-lg border border-gray-400 bg-white px-4 py-2 font-semibold text-gray-700 shadow-sm transition-shadow hover:shadow-md focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-gray-500 focus-visible:ring-offset-2">
                                <StopIcon />
                                Stop
                            </button>
                        )}
                        {/* Green on white; the shadow grows on hover. No hover effect while disabled. */}
                        <button type="button"
                            className="inline-flex items-center gap-2 cursor-pointer rounded-lg border border-green-600 bg-white px-4 py-2 font-semibold text-green-700 shadow-sm transition-shadow hover:shadow-md focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-green-600 focus-visible:ring-offset-2 disabled:cursor-not-allowed disabled:opacity-50 disabled:hover:shadow-sm"
                            disabled={busy || !code.trim() || !canRun}
                            title={runDisabledReason || undefined}
                            onClick={() => onRun(index, code)}>
                            {runDisabledReason ? <CrossCircleIcon /> : <PlayIcon />}
                            {busy ? "Running…" : "Run"}
                        </button>
                    </div>
                )}
            </div>
            {editError && <p role="alert" className="text-sm text-red-700">{editError}</p>}
            {!canRun && !readOnly && <p className="text-sm text-gray-600">{activity.language ? `Execution is not available for this activity’s language (${activity.language}).` : "The teacher needs to set a programming language for this activity."}</p>}
            {/* The editor keeps Tab for indenting, so say how to leave it with the keyboard. */}
            {!readOnly && (
                <p className="text-sm text-gray-600">
                    In the code editor, Tab adds an indent. Press <kbd className="rounded border border-gray-400 px-1">{tabFocusKeys}</kbd> to
                    make Tab move out of the editor instead, and press it again to switch back.
                </p>
            )}
            {/* 4 quadrants */}
            {/* added overflow-hidden so nothing pokes past the rounded border */}
            <ResizablePanelGroup
            orientation="horizontal"
            className="h-[90vh] min-h-[600px] shrink-0 overflow-hidden rounded-lg border"
            >
            <ResizablePanel defaultSize="30%">
                <ResizablePanelGroup orientation="vertical">
                {/* Quadrant 1 - Question area */}
                <ResizablePanel defaultSize="55%">
                    <div className="flex h-full p-6">
                        <p className="font-semibold text-2xl whitespace-pre-wrap">{question.question}</p>
                    </div>
                </ResizablePanel>

                <ResizableHandle withHandle />

                {/* Quadrant 3 - Correct output */ }
                <ResizablePanel defaultSize="45%">
                    <div className="flex h-full flex-col gap-3 p-6">
                        <h3 className="text-2xl font-semibold">Correct Output</h3>
                        <p className="text-lg whitespace-pre-wrap">{question.output}</p>
                    </div>
                </ResizablePanel>
                </ResizablePanelGroup>
            </ResizablePanel>
            <ResizableHandle withHandle />
            <ResizablePanel defaultSize="70%">
                <ResizablePanelGroup orientation="vertical">

                {/* Quadrant 2 - Code area */}
                {/* the class paints the editor's scrollbar strip white, so the
                    current-line box stops at the scrollbar instead of showing through it. */}
                <ResizablePanel defaultSize="75%" className="[&_.monaco-editor_.scrollbar.vertical]:bg-[#fffffe]!">
                    <Editor
                        key={`${activity.language}:${index}`}
                        language={language === "other" || !language ? "plaintext" : language}
                        defaultValue={code}
                        onChange={(value) => {
                            if (!applyingSharedCode.current) onCodeChange?.(index, value ?? "");
                        }}
                        options={{
                            fontSize: 18,
                            readOnly,
                            automaticLayout: true,
                            quickSuggestions: { other: true, comments: false, strings: false },
                            minimap: { enabled: false },
                            // removes the strip on the right edge (its border line and
                            // the little "—" cursor mark) that overlapped the panel's edge.
                            overviewRulerLanes: 0,
                            overviewRulerBorder: false,
                            hideCursorInOverviewRuler: true,
                            // keep the scrollbar strip shown, so the current-line
                            // box ends at its left edge instead of running under it.
                            scrollbar: { vertical: "visible" },
                        }}
                        onMount={handleMount}
                    />
                </ResizablePanel>

                <ResizableHandle withHandle />

                {/* Quadrant 4 - Output: your own runs, or the student's when showing their work */}
                <ResizablePanel defaultSize="25%">
                    <div className={`flex h-full flex-col gap-2 overflow-auto p-6 ${outputBox}`}>
                        <div className="flex flex-wrap items-center gap-3">
                            <h3 className="font-semibold text-2xl">{onRun ? "Your" : "Student"} Output</h3>
                            {check && (
                                <span role="status" className={`rounded-full px-3 py-0.5 text-sm font-semibold text-white ${check.correct ? "bg-green-700" : "bg-red-700"}`}>
                                    {check.correct ? "✓ Correct" : "✗ Doesn't match"}
                                </span>
                            )}
                        </div>
                        {check && !check.correct && (
                            <p className="text-sm text-red-800">
                                {check.line === null
                                    ? "The output matches, but the program didn't finish successfully."
                                    : `Line ${check.line}: expected ${check.expected === null ? "nothing" : `"${check.expected}"`}, got ${check.actual === null ? "nothing" : `"${check.actual}"`}.`}
                            </p>
                        )}
                        <pre aria-live="polite" aria-label="Execution output" className="whitespace-pre-wrap font-mono text-sm">
                            {/* Output, then the status under it. The placeholder only shows when there's neither. */}
                            {output}
                            {status && `${output ? "\n" : ""}${status}`}
                            {!output && !status && (onRun ? "Run your code to see output here." : emptyMessage ?? (role === "teacher" ? "Student output will appear here." : ""))}
                        </pre>
                    </div>
                </ResizablePanel>
                </ResizablePanelGroup>
            </ResizablePanel>
            </ResizablePanelGroup>
        </section>
    )
}
