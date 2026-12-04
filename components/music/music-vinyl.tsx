/** The vinyl disc and tonearm share the playback state of their parent surface. */
export function MusicVinyl({ coverUrl, playing }: { coverUrl?: string; playing: boolean }) {
    return (
        <div className="music-player-vinyl-area" aria-hidden="true">
            <div className="music-player-vinyl-glow" />
            <div className="music-player-vinyl" {...(playing ? { "data-spinning": "" } : {})}>
                <div className="music-player-vinyl-groove music-player-vinyl-groove-1" />
                <div className="music-player-vinyl-groove music-player-vinyl-groove-2" />
                <div className="music-player-vinyl-groove music-player-vinyl-groove-3" />
                <div className="music-player-vinyl-center">
                    {coverUrl ? (
                        <img src={coverUrl} alt="" className="music-player-vinyl-cover" />
                    ) : (
                        <div className="music-player-vinyl-cover-placeholder">
                            <svg width="32" height="32" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1">
                                <path d="M9 18V5l12-2v13" /><circle cx="6" cy="18" r="3" /><circle cx="18" cy="16" r="3" />
                            </svg>
                        </div>
                    )}
                </div>
                <div className="music-player-vinyl-dot" />
            </div>
            <div className="music-player-tonearm" {...(playing ? { "data-playing": "" } : {})}>
                <div className="music-player-tonearm-pivot" />
                <div className="music-player-tonearm-arm" />
                <div className="music-player-tonearm-joint" />
                <div className="music-player-tonearm-head" />
            </div>
        </div>
    );
}
