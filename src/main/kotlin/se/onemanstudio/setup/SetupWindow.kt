package se.onemanstudio.setup

import java.lang.management.ManagementFactory
import kotlin.time.Duration
import kotlin.time.Duration.Companion.milliseconds
import kotlin.time.Duration.Companion.minutes

/**
 * How long after the server starts the first-run setup stays open. Until an account exists, whoever opens
 * `/setup` first chooses the admin password, so a fresh server that was started and forgotten must not stay
 * claimable. Restarting the server (something only its owner can do) opens the setup again.
 */
internal val SETUP_WINDOW = 30.minutes

internal fun sinceServerStart(): Duration = ManagementFactory.getRuntimeMXBean().uptime.milliseconds

internal fun setupWindowOpen(sinceStart: Duration = sinceServerStart()): Boolean = sinceStart < SETUP_WINDOW

/**
 * Why `POST /setup/api/save` must be refused, or null when it may go ahead. The setup only ever
 * creates the first configuration: once one exists it is closed, also when services failed to start
 * with it (otherwise a failed boot would let anyone replace the admin password and the server salt).
 */
internal fun setupSaveRefusal(configExists: Boolean, windowOpen: Boolean): String? = when {
    configExists -> "Setup already completed. Use server access for config changes."
    !windowOpen -> "Setup closed ${SETUP_WINDOW.inWholeMinutes} minutes after the server started. Restart the server to open it again."
    else -> null
}
