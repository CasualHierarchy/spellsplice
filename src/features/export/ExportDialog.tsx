
import { useRef, useState } from 'react';
import {
    Dialog,
    DialogContent,
    DialogDescription,
    DialogFooter,
    DialogHeader,
    DialogTitle,
} from '@/components/ui/dialog';
import { Button } from '@/components/ui/button';
import type { Clip } from '@/types/clip';
import type { MediaSource } from '@/types/source';
import type { Player } from '@/types/player';
import type { ProjectConfig } from '@/types/config';
import { openOverlaySaveDialog } from './codec';
import {
    exportVideo,
    exportTransparentOverlay,
    type ExportProgress,
} from '@/features/export';

interface ExportDialogProps {
    open: boolean;
    onClose: () => void;
    videoClips: Clip[];
    audioClips: Clip[];
    sources: MediaSource[];
    players: Player[];
    config: ProjectConfig;
}

type Status = 'idle' | 'running' | 'done' | 'error';
type ExportKind = 'video' | 'transparent';

function formatEta(seconds: number): string {
    if (seconds <= 0 || !isFinite(seconds)) return '--:--';
    const m = Math.floor(seconds / 60);
    const s = Math.floor(seconds % 60);
    return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
}

function phaseLabel(p: ExportProgress): string {
    switch (p.phase) {
        case 'loading': return p.message;
        case 'audio': return `Extracting audio…`;
        case 'frames':
            return `${p.message} — ETA ${formatEta(p.eta)}`;
    }
}

const canExport = 'showSaveFilePicker' in window;

export function ExportDialog({
    open,
    onClose,
    videoClips,
    audioClips,
    sources,
    players,
    config,
}: ExportDialogProps) {
    const [status, setStatus] = useState<Status>('idle');
    const [progress, setProgress] = useState<ExportProgress | null>(null);
    const [error, setError] = useState<string | null>(null);
    const [fps, setFps] = useState(60);
    const [rangeStart, setRangeStart] = useState('0');
const [rangeEnd, setRangeEnd] = useState('');
    const [exportKind, setExportKind] = useState<ExportKind>('video');
    const abortRef = useRef<AbortController | null>(null);

    const pct = progress && progress.totalFrames > 0
        ? (progress.currentFrame / progress.totalFrames) * 100
        : 0;

    const overlay = {
        overlayStartHidden: config.overlayStartHidden,
        annotationSlots: config.annotationSlots,
        scoreboard: config.scoreboard,
        handStack: config.handStack,
        cardDisplay: config.cardDisplay,
        annotationConfig: config.annotationConfig,
        layers: config.layers,
    };

    const handleClose = () => {
        if (status === 'running') return;
        setStatus('idle');
        setProgress(null);
        setError(null);
        onClose();
    };

    const startExport = async (kind: ExportKind) => {
        if (kind === 'video' && videoClips.length === 0) return;

        const abort = new AbortController();
        abortRef.current = abort;
        setExportKind(kind);
        setStatus('running');
        setProgress(null);
        setError(null);

        try {
            if (kind === 'video') {
                await exportVideo(
                    videoClips,
                    audioClips,
                    sources,
                    players,
                    setProgress,
                    abort.signal,
                    { fps, overlay },
                );
            } else {
    const writableStream = await openOverlaySaveDialog();

    await exportTransparentOverlay(
                    videoClips,
                    audioClips,
                    players,
                    setProgress,
                    abort.signal,
                     {
                        fps,
                        overlay,
                        startTime: Number(rangeStart),
                        endTime: rangeEnd.trim() === '' ? timelineDuration : Number(rangeEnd),
                    },
                    writableStream,
                );
            }

            setStatus('done');
        } catch (err) {
            if (err instanceof DOMException && err.name === 'AbortError') {
                setStatus('idle');
                setProgress(null);
            } else {
                setError(err instanceof Error ? err.message : String(err));
                setStatus('error');
            }
        }
    };

    const handleCancel = () => {
        abortRef.current?.abort();
    };

    const noClips = videoClips.length === 0;
const clipEnds = [...videoClips, ...audioClips].map(
    c => c.time + c.duration
);

const eventEnds = players.flatMap(p =>
    p.track.events.map(e =>
        e.time + ('duration' in e && typeof e.duration === 'number' ? e.duration : 0)
    )
);

const timelineDuration = Math.max(0, ...clipEnds, ...eventEnds);
    return (
        <Dialog
            open={open}
            onOpenChange={(isOpen) => { if (!isOpen) handleClose(); }}
        >
            <DialogContent showCloseButton={status !== 'running'}>
                <DialogHeader>
                    <DialogTitle>Export</DialogTitle>
                    {status === 'idle' && (
                        <DialogDescription>
                            Choose a video export or an isolated transparent overlay sequence.
                        </DialogDescription>
                    )}
                </DialogHeader>

                {status === 'idle' && (
                    <>
                        <div className="flex flex-col gap-4 py-2">
                            <label className="flex flex-col gap-1 text-sm">
                                Frame rate
                                <select
                                    value={fps}
                                    onChange={(e) => setFps(Number(e.target.value))}
                                    className="rounded-md border border-input bg-background px-3 py-1.5 text-sm"
                                >
                                    <option value={60}>60 fps</option>
                                    <option value={30}>30 fps</option>
                                </select>
                            </label>

                            <div className="flex flex-col gap-2">
                                <Button
                                    onClick={() => startExport('video')}
                                    disabled={noClips || !canExport}
                                >
                                    Export Video (MP4 / WebM)
                                </Button>
                                {!canExport && (
                                    <p className="text-xs text-muted-foreground">
                                        Video export requires Chrome or Edge with file-saving support.
                                    </p>
                                )}
                                {noClips && (
                                    <p className="text-xs text-muted-foreground">
                                        Add video clips before exporting a video.
                                    </p>
                                )}

                                <div className="grid grid-cols-2 gap-3">
    <label className="text-xs text-muted-foreground">
        Start time (seconds)
        <input
            type="number"
            min="0"
            max={timelineDuration}
            step="0.1"
            value={rangeStart}
            onChange={e => setRangeStart(e.target.value)}
            className="mt-1 w-full rounded-md border bg-background px-3 py-2 text-sm text-foreground"
        />
    </label>

    <label className="text-xs text-muted-foreground">
        End time (seconds)
        <input
            type="number"
            min="0"
            max={timelineDuration}
            step="0.1"
            placeholder={timelineDuration.toFixed(1)}
            value={rangeEnd}
            onChange={e => setRangeEnd(e.target.value)}
            className="mt-1 w-full rounded-md border bg-background px-3 py-2 text-sm text-foreground"
        />
    </label>
</div>

<p className="text-xs text-muted-foreground">
    Leave end time blank to export to the end of the timeline.
    When importing a partial sequence into DaVinci Resolve, place it at the selected start time.
</p>

<Button
    variant="outline"
    onClick={() => startExport('transparent')}
>
    Export Transparent Overlay (PNG ZIP)
</Button>
                                <p className="text-xs text-muted-foreground">
                                    Exports numbered transparent PNG frames without the gameplay video or audio.
                                </p>
                            </div>
                        </div>

                        <DialogFooter>
                            <Button variant="outline" onClick={handleClose}>
                                Cancel
                            </Button>
                        </DialogFooter>
                    </>
                )}

                {status === 'running' && (
                    <>
                        <div className="flex flex-col gap-3 py-2">
                            <p className="text-sm text-muted-foreground">
                                {progress ? phaseLabel(progress) : 'Starting…'}
                            </p>
                            <div className="h-2 w-full rounded-full bg-muted overflow-hidden">
                                <div
                                    className="h-full bg-primary transition-all duration-150"
                                    style={{ width: `${pct}%` }}
                                />
                            </div>
                            {progress && progress.rate > 0 && (
                                <p className="text-xs text-muted-foreground">
                                    {progress.rate.toFixed(1)} frames per second
                                </p>
                            )}
                        </div>
                        <DialogFooter>
                            <Button variant="outline" onClick={handleCancel}>
                                Cancel
                            </Button>
                        </DialogFooter>
                    </>
                )}

                {status === 'done' && (
                    <>
                        <p className="py-2 text-sm text-muted-foreground">
                            Export complete — file saved.
                        </p>
                        <DialogFooter>
                            <Button onClick={handleClose}>Close</Button>
                        </DialogFooter>
                    </>
                )}

                {status === 'error' && (
                    <>
                        <div className="py-2 flex flex-col gap-2">
                            <p className="text-sm text-destructive">
                                Export failed: {error}
                            </p>
                        </div>
                        <DialogFooter>
                            <Button variant="outline" onClick={handleClose}>
                                Close
                            </Button>
                            <Button onClick={() => startExport(exportKind)}>
                                Retry
                            </Button>
                        </DialogFooter>
                    </>
                )}
            </DialogContent>
        </Dialog>
    );
}
