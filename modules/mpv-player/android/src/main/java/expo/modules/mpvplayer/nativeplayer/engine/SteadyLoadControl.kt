package expo.modules.mpvplayer.nativeplayer.engine

import androidx.media3.common.Timeline
import androidx.media3.exoplayer.LoadControl
import androidx.media3.exoplayer.analytics.PlayerId
import androidx.media3.exoplayer.source.MediaSource
import androidx.media3.exoplayer.source.TrackGroupArray
import androidx.media3.exoplayer.trackselection.ExoTrackSelection
import androidx.media3.exoplayer.upstream.Allocator

/** The forward buffer kept topped up, as long as it fits in the bytes set aside for it. */
internal const val STEADY_BUFFER_US = 60_000_000L

/** The byte pool a 256 MB heap gets, see the companion constants of the player. */
private const val MAX_TARGET_BUFFER_BYTES = 96L * 1024 * 1024

/**
 * The byte pool for a heap of this size: 96 MiB of 256 MB, and the same share of
 * a smaller one. A 1 GB Fire TV Stick gives an app 128 MB, which 96 MiB of video
 * would all but fill.
 */
internal fun targetBufferBytes(maxHeapBytes: Long): Int =
    minOf(MAX_TARGET_BUFFER_BYTES, maxHeapBytes * 3 / 8).toInt()

/**
 * Keeps the forward buffer topped up instead of letting it drain.
 *
 * media3 loads up to the maximum, stops, and starts again only once the buffer
 * is down to the minimum. With a 5 s minimum, a server that takes longer than
 * that to answer (a busy hard drive) freezes the picture, whatever the 30 s held
 * a moment before. This goes on loading, up to [STEADY_BUFFER_US], for as long
 * as the allocator holds less than [steadyBytes]; past that, [delegate] alone
 * decides, so a fast file uses no more memory than it did.
 *
 * Every method is forwarded by hand: Kotlin's `by` skips the default methods of
 * a Java interface, and most of LoadControl's are.
 *
 * TWIN: exoplayer-player and mpv-player's native engine each carry a copy.
 */
internal class SteadyLoadControl(
    private val delegate: LoadControl,
    private val steadyBytes: Int,
) : LoadControl {
    override fun shouldContinueLoading(parameters: LoadControl.Parameters): Boolean {
        // Always asked: it keeps its own loading state from one call to the next.
        val wanted = delegate.shouldContinueLoading(parameters)
        return wanted ||
            (parameters.bufferedDurationUs < STEADY_BUFFER_US &&
                delegate.getAllocator(parameters.playerId).totalBytesAllocated < steadyBytes)
    }

    override fun shouldStartPlayback(parameters: LoadControl.Parameters): Boolean =
        delegate.shouldStartPlayback(parameters)

    override fun shouldContinuePreloading(
        playerId: PlayerId,
        timeline: Timeline,
        mediaPeriodId: MediaSource.MediaPeriodId,
        bufferedDurationUs: Long,
    ): Boolean = delegate.shouldContinuePreloading(playerId, timeline, mediaPeriodId, bufferedDurationUs)

    override fun onPrepared(playerId: PlayerId) = delegate.onPrepared(playerId)

    override fun onTracksSelected(
        parameters: LoadControl.Parameters,
        trackGroups: TrackGroupArray,
        trackSelections: Array<out ExoTrackSelection?>,
    ) = delegate.onTracksSelected(parameters, trackGroups, trackSelections)

    override fun onStopped(playerId: PlayerId) = delegate.onStopped(playerId)

    override fun onReleased(playerId: PlayerId) = delegate.onReleased(playerId)

    override fun getAllocator(playerId: PlayerId): Allocator = delegate.getAllocator(playerId)

    override fun getBackBufferDurationUs(playerId: PlayerId): Long =
        delegate.getBackBufferDurationUs(playerId)

    override fun retainBackBufferFromKeyframe(playerId: PlayerId): Boolean =
        delegate.retainBackBufferFromKeyframe(playerId)
}
