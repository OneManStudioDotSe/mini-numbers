package se.onemanstudio.analytics

import org.jetbrains.exposed.v1.jdbc.insert
import org.jetbrains.exposed.v1.jdbc.transactions.transaction
import org.junit.After
import org.junit.Test
import org.slf4j.LoggerFactory
import se.onemanstudio.api.models.StatEntry
import se.onemanstudio.config.models.*
import se.onemanstudio.config.models.DatabaseConfig
import se.onemanstudio.core.ServiceManager
import se.onemanstudio.db.Events
import se.onemanstudio.db.Projects
import se.onemanstudio.utils.OTHER_LABEL
import se.onemanstudio.utils.generateActivityHeatmap
import se.onemanstudio.utils.generateReport
import java.time.LocalDateTime
import java.util.UUID
import kotlin.test.assertEquals

/**
 * The report's breakdowns add up to the whole ("Other" row), and its activity grid stays inside the period.
 */
class ReportBreakdownTest {

    private val logger = LoggerFactory.getLogger("ReportBreakdownTest")

    @After
    fun releaseServices() {
        ServiceManager.shutdown(logger)
    }

    private fun createTestConfig(): AppConfig {
        return AppConfig(
            security = SecurityConfig(
                adminUsername = "test",
                adminPassword = "testpassword123",
                serverSalt = "test-salt-" + "x".repeat(50),
                allowedOrigins = emptyList()
            ),
            database = DatabaseConfig(
                type = DatabaseType.SQLITE,
                path = "./test-dbs/breakdown-test-${System.currentTimeMillis()}-${Thread.currentThread().id}.db",
                host = null,
                port = null,
                name = null,
                username = null,
                password = null,
            ),
            server = ServerConfig(port = 8080, isDevelopment = true),
            geoip = GeoIPConfig(databasePath = "src/main/resources/geo/geolite2-city.mmdb"),
            rateLimit = RateLimitConfig(perIpRequestsPerMinute = 1000, perApiKeyRequestsPerMinute = 10000)
        )
    }

    private fun initAndSeed(
        customSetup: ((UUID) -> Unit)? = null
    ): UUID {
        val config = createTestConfig()
        ServiceManager.reload(config, logger)

        val projectId = UUID.randomUUID()
        transaction {
            Projects.insert {
                it[id] = projectId
                it[name] = "Test Project"
                it[domain] = "test.com"
                it[apiKey] = "test-key-${UUID.randomUUID()}"
            }
        }

        if (customSetup != null) {
            transaction { customSetup(projectId) }
        }

        return projectId
    }

    @Test
    fun `generateActivityHeatmap leaves out page views after the end of the period`() {
        val now = LocalDateTime.now()
        val projectId = initAndSeed { pid ->
            listOf(now.minusDays(10), now.minusDays(2)).forEachIndexed { i, at ->
                Events.insert {
                    it[Events.projectId] = pid
                    it[visitorHash] = "visitor-$i"
                    it[sessionId] = "session-$i"
                    it[eventType] = "pageview"
                    it[path] = "/home"
                    it[timestamp] = at
                    it[duration] = 0
                }
            }
        }

        // The previous week (14 to 7 days ago) holds one of the two page views
        val previousWeek = generateActivityHeatmap(projectId, now.minusDays(14), now.minusDays(7))
        assertEquals(1, previousWeek.sumOf { it.count })
    }

    @Test
    fun `generateReport folds what the top 10 leave out into Other, so shares add up to every page view`() {
        val now = LocalDateTime.now()
        val projectId = initAndSeed { pid ->
            // 12 referrers: the first has 12 page views, the last has 1
            (1..12).forEach { n ->
                repeat(13 - n) { i ->
                    Events.insert {
                        it[Events.projectId] = pid
                        it[visitorHash] = "visitor-$n-$i"
                        it[sessionId] = "session-$n-$i"
                        it[eventType] = "pageview"
                        it[path] = "/home"
                        it[referrer] = "https://site$n.example"
                        it[browser] = "Chrome"
                        it[timestamp] = now.minusHours(1)
                        it[duration] = 0
                    }
                }
            }
        }

        val report = generateReport(projectId, now.minusDays(1), now.plusMinutes(1))

        assertEquals(11, report.referrers.size, "top 10 and Other")
        assertEquals(StatEntry(OTHER_LABEL, 3), report.referrers.last(), "the 11th and 12th referrers: 2 + 1")
        assertEquals(report.totalViews, report.referrers.sumOf { it.value })
        assertEquals(listOf(StatEntry("Chrome", 78)), report.browsers, "no Other row when nothing is left out")
    }
}
