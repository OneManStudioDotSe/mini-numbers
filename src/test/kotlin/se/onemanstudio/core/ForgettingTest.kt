package se.onemanstudio.core

import org.jetbrains.exposed.v1.core.eq
import org.jetbrains.exposed.v1.jdbc.insert
import org.jetbrains.exposed.v1.jdbc.selectAll
import org.jetbrains.exposed.v1.jdbc.transactions.transaction
import org.junit.After
import org.junit.Test
import org.slf4j.LoggerFactory
import se.onemanstudio.config.models.AppConfig
import se.onemanstudio.config.models.DatabaseConfig
import se.onemanstudio.config.models.DatabaseType
import se.onemanstudio.config.models.GeoIPConfig
import se.onemanstudio.config.models.RateLimitConfig
import se.onemanstudio.config.models.SecurityConfig
import se.onemanstudio.config.models.ServerConfig
import se.onemanstudio.db.BotHits
import se.onemanstudio.db.Events
import se.onemanstudio.db.Projects
import java.time.LocalDateTime
import java.util.UUID
import kotlin.test.assertEquals
import kotlin.test.assertNotEquals

/**
 * The privacy promise, with the clock in the test's hands: a visitor's code changes when its period ends, and
 * events older than the retention period are deleted.
 */
class ForgettingTest {

    private val logger = LoggerFactory.getLogger("ForgettingTest")
    private val salt = "forgetting-salt-" + "x".repeat(50)

    @After
    fun releaseServices() {
        ServiceManager.shutdown(logger)
    }

    private fun hashAt(moment: LocalDateTime) =
        AnalyticsSecurity.generateVisitorHash("203.0.113.7", "Mozilla/5.0", "project-1", moment)

    @Test
    fun `a visitor keeps one code during a day and gets a new one at midnight`() {
        AnalyticsSecurity.init(salt, rotationHours = 24)

        val morning = hashAt(LocalDateTime.of(2026, 12, 22, 0, 0))
        assertEquals(morning, hashAt(LocalDateTime.of(2026, 12, 22, 23, 59, 59)), "same day, same code")
        assertNotEquals(morning, hashAt(LocalDateTime.of(2026, 12, 23, 0, 0)), "the next day starts a new code")
        assertNotEquals(morning, hashAt(LocalDateTime.of(2026, 12, 21, 23, 59, 59)), "the day before had another")
    }

    @Test
    fun `with a one hour period the code changes every hour`() {
        AnalyticsSecurity.init(salt, rotationHours = 1)

        val first = hashAt(LocalDateTime.of(2026, 12, 22, 10, 0))
        assertEquals(first, hashAt(LocalDateTime.of(2026, 12, 22, 10, 59, 59)))
        assertNotEquals(first, hashAt(LocalDateTime.of(2026, 12, 22, 11, 0)))
    }

    @Test
    fun `with a week long period the code lasts seven days and no longer`() {
        AnalyticsSecurity.init(salt, rotationHours = 168)

        // Periods are counted from 1 January 2024, so one starts on 21 December 2026 (156 weeks later)
        val start = LocalDateTime.of(2026, 12, 21, 0, 0)
        assertEquals(hashAt(start), hashAt(start.plusDays(7).minusSeconds(1)))
        assertNotEquals(hashAt(start), hashAt(start.plusDays(7)))
        assertNotEquals(hashAt(start), hashAt(start.minusSeconds(1)))
    }

    @Test
    fun `a code never comes back in a later period`() {
        AnalyticsSecurity.init(salt, rotationHours = 24)

        val codes = (0L until 400L).map { hashAt(LocalDateTime.of(2026, 1, 1, 12, 0).plusDays(it)) }
        assertEquals(400, codes.toSet().size)
    }

    @Test
    fun `events older than the retention period are deleted and newer ones stay`() {
        val now = LocalDateTime.of(2026, 12, 22, 12, 0)
        val projectId = projectWithEventsAt(
            now.minusDays(31), now.minusDays(30).minusSeconds(1), now.minusDays(30).plusSeconds(1), now.minusDays(1), now,
        )

        assertEquals(2, ServiceManager.purgeOldEvents(retentionDays = 30, now = now))
        assertEquals(listOf("/2", "/3", "/4"), pathsOf(projectId))
        assertEquals(0, ServiceManager.purgeOldEvents(retentionDays = 30, now = now), "a second run finds nothing more")
    }

    @Test
    fun `the bot count is forgotten with the events of the same hours`() {
        val now = LocalDateTime.of(2026, 12, 22, 12, 0)
        val projectId = projectWithEventsAt()
        transaction {
            listOf(now.minusDays(31), now.minusDays(1)).forEach { at ->
                BotHits.insert {
                    it[BotHits.projectId] = projectId
                    it[hour] = at
                    it[views] = 3
                }
            }
        }

        ServiceManager.purgeOldEvents(retentionDays = 30, now = now)
        assertEquals(listOf(now.minusDays(1)), transaction { BotHits.selectAll().map { it[BotHits.hour] } })
    }

    @Test
    fun `a retention of zero days keeps every event`() {
        val now = LocalDateTime.of(2026, 12, 22, 12, 0)
        val projectId = projectWithEventsAt(now.minusYears(5), now.minusDays(1))

        assertEquals(0, ServiceManager.purgeOldEvents(retentionDays = 0, now = now))
        assertEquals(listOf("/0", "/1"), pathsOf(projectId))
    }

    /** A project with one page view at each of [moments], on paths /0, /1, ... in that order. */
    private fun projectWithEventsAt(vararg moments: LocalDateTime): UUID {
        ServiceManager.reload(
            AppConfig(
                security = SecurityConfig(
                    adminUsername = "test",
                    adminPassword = "testpassword123",
                    serverSalt = salt,
                    allowedOrigins = emptyList(),
                ),
                database = DatabaseConfig(
                    type = DatabaseType.SQLITE,
                    path = "./test-dbs/forgetting-${System.currentTimeMillis()}-${Thread.currentThread().id}.db",
                    host = null, port = null, name = null, username = null, password = null,
                ),
                server = ServerConfig(port = 8080, isDevelopment = true),
                geoip = GeoIPConfig(databasePath = "src/main/resources/geo/geolite2-city.mmdb"),
                rateLimit = RateLimitConfig(perIpRequestsPerMinute = 1000, perApiKeyRequestsPerMinute = 10000),
            ),
            logger,
        )
        val projectId = UUID.randomUUID()
        transaction {
            Projects.insert {
                it[id] = projectId
                it[name] = "Forgetting"
                it[domain] = "test.com"
                it[apiKey] = "test-key-${UUID.randomUUID()}"
            }
            moments.forEachIndexed { index, moment ->
                Events.insert {
                    it[Events.projectId] = projectId
                    it[visitorHash] = "visitor-$index"
                    it[sessionId] = "session-$index"
                    it[eventType] = "pageview"
                    it[path] = "/$index"
                    it[timestamp] = moment
                    it[duration] = 0
                }
            }
        }
        return projectId
    }

    private fun pathsOf(projectId: UUID): List<String> = transaction {
        Events.selectAll().where { Events.projectId eq projectId }.map { it[Events.path] }.sorted()
    }
}
