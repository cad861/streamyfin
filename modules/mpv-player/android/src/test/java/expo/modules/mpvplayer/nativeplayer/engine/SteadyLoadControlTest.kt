package expo.modules.mpvplayer.nativeplayer.engine

import androidx.media3.common.C
import androidx.media3.common.MediaItem
import androidx.media3.exoplayer.DefaultLoadControl
import androidx.media3.exoplayer.LoadControl
import androidx.media3.exoplayer.analytics.PlayerId
import androidx.media3.exoplayer.source.MediaSource
import androidx.media3.exoplayer.source.SinglePeriodTimeline
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config

@RunWith(RobolectricTestRunner::class)
@Config(sdk = [34])
class SteadyLoadControlTest {
    private val mib = 1024 * 1024
    private val player = PlayerId("test")

    // media3 looks the item up, to tell a local file from a stream.
    private val stream = SinglePeriodTimeline(
        /* durationUs = */ 3_600 * C.MICROS_PER_SECOND,
        /* isSeekable = */ true,
        /* isDynamic = */ false,
        /* useLiveConfiguration = */ false,
        /* manifest = */ null,
        MediaItem.fromUri("http://server.invalid/film"),
    )

    private val media3 = DefaultLoadControl.Builder()
        .setBufferDurationsMs(5_000, 30_000, 2_500, 5_000)
        .setTargetBufferBytes(48 * mib)
        .setPrioritizeTimeOverSizeThresholds(true)
        .build()

    private fun at(bufferedSeconds: Long) = LoadControl.Parameters(
        player,
        stream,
        MediaSource.MediaPeriodId(stream.getUidOfPeriod(0)),
        /* playbackPositionUs = */ 0,
        bufferedSeconds * C.MICROS_PER_SECOND,
        /* playbackSpeed = */ 1f,
        /* playWhenReady = */ true,
        /* rebuffering = */ false,
        /* targetLiveOffsetUs = */ C.TIME_UNSET,
        /* lastRebufferRealtimeMs = */ C.TIME_UNSET,
    )

    private fun steady() = SteadyLoadControl(media3, steadyBytes = 24 * mib).also { it.onPrepared(player) }

    private fun hold(control: LoadControl, bytes: Int) {
        val allocator = control.getAllocator(player)
        while (allocator.totalBytesAllocated < bytes) allocator.allocate()
    }

    // The freeze as it happened: media3 fills up, stops, and lets the buffer drain.
    @Test
    fun topsUpWhereMedia3LetsTheBufferDrain() {
        media3.onPrepared(player)
        media3.shouldContinueLoading(at(30))
        assertFalse(media3.shouldContinueLoading(at(12)))

        val control = steady()
        control.shouldContinueLoading(at(30))
        assertTrue(control.shouldContinueLoading(at(12)))
        assertTrue(control.shouldContinueLoading(at(45)))
    }

    @Test
    fun stopsAtAMinute() {
        assertFalse(steady().shouldContinueLoading(at(60)))
    }

    @Test
    fun leavesAFastFileToMedia3() {
        val control = steady()
        hold(control, 24 * mib)
        control.shouldContinueLoading(at(30))
        assertFalse(control.shouldContinueLoading(at(12)))
        assertTrue(control.shouldContinueLoading(at(4)))
    }

    @Test
    fun sizesTheBytePoolByTheHeap() {
        assertEquals(96 * mib, targetBufferBytes(256L * mib))
        assertEquals(96 * mib, targetBufferBytes(512L * mib))
        assertEquals(48 * mib, targetBufferBytes(128L * mib))
    }
}
