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
import se.onemanstudio.routing.computeGlobeData
import se.onemanstudio.utils.generateReport
import se.onemanstudio.utils.getCurrentPeriod
import se.onemanstudio.utils.generateTimeSeries
import se.onemanstudio.utils.reportScope
import se.onemanstudio.utils.filterOptions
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
        kind: String = "website",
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
                it[Projects.kind] = kind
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

    private fun event(
        pid: UUID, session: String, type: String, at: LocalDateTime,
        visitor: String = "visitor-$session", pagePath: String = "/home", from: String? = null
    ) {
        Events.insert {
            it[Events.projectId] = pid
            it[visitorHash] = visitor
            it[sessionId] = session
            it[eventType] = type
            it[path] = pagePath
            it[country] = from
            it[latitude] = if (from == null) null else 59.3
            it[longitude] = if (from == null) null else 18.0
            it[timestamp] = at
            it[duration] = 0
        }
    }

    @Test
    fun `a visitor is someone with a page view`() {
        val now = LocalDateTime.now()
        val projectId = initAndSeed { pid ->
            event(pid, "a", "pageview", now.minusHours(2))
            event(pid, "b", "custom", now.minusHours(1)) // an event without a page view in the period
        }

        val report = generateReport(projectId, now.minusDays(1), now.plusMinutes(1))

        assertEquals(1, report.totalViews)
        assertEquals(1, report.uniqueVisitors)
    }

    @Test
    fun `a session lasts from its first event to its last, whatever the heartbeat interval`() {
        val now = LocalDateTime.now()
        val projectId = initAndSeed { pid ->
            // Two heartbeats 10 seconds apart: 20 seconds, where heartbeats x 30 said 60
            event(pid, "a", "pageview", now.minusMinutes(30))
            event(pid, "a", "heartbeat", now.minusMinutes(30).plusSeconds(10))
            event(pid, "a", "heartbeat", now.minusMinutes(30).plusSeconds(20))
            event(pid, "b", "pageview", now.minusMinutes(20)) // a single event: 0 seconds
        }

        val report = generateReport(projectId, now.minusDays(1), now.plusMinutes(1))

        assertEquals(2, report.totalSessions)
        assertEquals(10.0, report.avgSessionDuration)
        assertEquals(50.0, report.bounceRate)
    }

    @Test
    fun `a report narrowed to one country counts only that country's views, visitors and sessions`() {
        val now = LocalDateTime.now()
        val projectId = initAndSeed { pid ->
            event(pid, "se-1", "pageview", now.minusHours(3), from = "SE")
            event(pid, "se-1", "pageview", now.minusHours(3).plusMinutes(1), pagePath = "/pricing", from = "SE")
            event(pid, "us-1", "pageview", now.minusHours(2), from = "US")
            event(pid, "us-2", "pageview", now.minusHours(1), from = "US")
        }
        val period = now.minusDays(1) to now.plusMinutes(1)

        val sweden = generateReport(projectId, period.first, period.second, reportScope(projectId, "country", "SE"))
        assertEquals(2, sweden.totalViews)
        assertEquals(1, sweden.uniqueVisitors)
        assertEquals(1, sweden.totalSessions)
        assertEquals(0.0, sweden.bounceRate)
        assertEquals(listOf(StatEntry("SE", 2)), sweden.countries)
        assertEquals(2, sweden.activityHeatmap.sumOf { it.count })
        val swedenSeries = generateTimeSeries(projectId, period.first, period.second, "7d", reportScope(projectId, "country", "SE"))
        assertEquals(2, swedenSeries.sumOf { it.views })

        assertEquals(4, generateReport(projectId, period.first, period.second).totalViews)
        assertEquals(null, reportScope(projectId, "referrer", "https://example.com"), "a referrer is only on a visit's first page view")
        assertEquals(null, reportScope(projectId, "country", " "))
    }

    private fun browserView(pid: UUID, session: String, label: String, at: LocalDateTime) {
        Events.insert {
            it[Events.projectId] = pid
            it[visitorHash] = "visitor-$session"
            it[sessionId] = session
            it[eventType] = "pageview"
            it[path] = "/home"
            it[browser] = label
            it[timestamp] = at
            it[duration] = 0
        }
    }

    @Test
    fun `a website's browsers are one row per browser, and Filter by one browser counts all its versions`() {
        val now = LocalDateTime.now()
        val projectId = initAndSeed { pid ->
            listOf("Chrome 159", "Chrome Mobile 159", "HeadlessChrome 158", "Mobile Safari 26", "Safari 26")
                .forEachIndexed { i, label -> browserView(pid, "s$i", label, now.minusHours(1)) }
        }
        val (start, end) = now.minusDays(1) to now.plusMinutes(1)
        val byBrowser = listOf(StatEntry("Chrome", 3), StatEntry("Safari", 2))

        assertEquals(byBrowser, generateReport(projectId, start, end).browsers)
        assertEquals(byBrowser, filterOptions(projectId, start, end)["browsers"], "Filter by offers the same rows")

        val chrome = generateReport(projectId, start, end, reportScope(projectId, "browser", "Chrome"))
        assertEquals(3, chrome.totalViews)
        assertEquals(listOf(StatEntry("Chrome", 3)), chrome.browsers)
        assertEquals(0, generateReport(projectId, start, end, reportScope(projectId, "browser", "Firefox")).totalViews)
    }

    @Test
    fun `an app keeps one row per version, since its versions are the point of the list`() {
        val now = LocalDateTime.now()
        val projectId = initAndSeed(kind = "app") { pid ->
            listOf("CornerShop 2.3 · iOS", "CornerShop 2.3 · iOS", "CornerShop 2 · iOS")
                .forEachIndexed { i, label -> browserView(pid, "s$i", label, now.minusHours(1)) }
        }
        val (start, end) = now.minusDays(1) to now.plusMinutes(1)

        assertEquals(
            listOf(StatEntry("CornerShop 2.3 · iOS", 2), StatEntry("CornerShop 2 · iOS", 1)),
            generateReport(projectId, start, end).browsers
        )
        assertEquals(1, generateReport(projectId, start, end, reportScope(projectId, "browser", "CornerShop 2 · iOS")).totalViews)
    }

    @Test
    fun `the globe counts page views, not heartbeats`() {
        val now = LocalDateTime.now()
        val projectId = initAndSeed { pid ->
            event(pid, "a", "pageview", now.minusMinutes(3), from = "SE")
            repeat(4) { event(pid, "a", "heartbeat", now.minusMinutes(2), from = "SE") }
        }

        val globe = computeGlobeData(projectId, now.minusMinutes(5))

        assertEquals(1, globe.visitors.single().count)
        assertEquals(1, globe.totalActive)
    }

    @Test
    fun `the globe of a period shows the page views its country bars count`() {
        val now = LocalDateTime.now()
        val projectId = initAndSeed { pid ->
            event(pid, "a", "pageview", now.minusDays(2), from = "SE")
            event(pid, "b", "pageview", now.minusDays(5), from = "SE")
            event(pid, "c", "pageview", now.minusDays(20), from = "SE")
            event(pid, "d", "pageview", now.minusHours(1)) // no place: in neither
        }

        val week = getCurrentPeriod("7d")
        val globe = computeGlobeData(projectId, week.first)
        val bars = generateReport(projectId, week.first, week.second).countries

        assertEquals(listOf(StatEntry("SE", 2)), bars)
        assertEquals(listOf("SE" to 2L), globe.visitors.map { it.country to it.count })
        assertEquals(2, globe.totalActive)
        assertEquals(3, computeGlobeData(projectId, getCurrentPeriod("30d").first).visitors.single().count)
        // Filter by narrows the globe like the report
        assertEquals(0, computeGlobeData(projectId, week.first, reportScope(projectId, "country", "NO")).visitors.size)
        assertEquals(2, computeGlobeData(projectId, week.first, reportScope(projectId, "country", "SE")).visitors.single().count)
        // and a period without visits is an empty globe
        assertEquals(0, computeGlobeData(projectId, now.minusMinutes(5)).visitors.size)
    }
}
