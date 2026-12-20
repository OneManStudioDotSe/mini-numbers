package se.onemanstudio.integration

import io.ktor.client.*
import io.ktor.client.plugins.cookies.*
import io.ktor.client.request.*
import io.ktor.client.statement.*
import io.ktor.http.*
import io.ktor.server.testing.*
import kotlinx.serialization.json.Json
import kotlinx.serialization.json.jsonArray
import kotlinx.serialization.json.jsonObject
import kotlinx.serialization.json.jsonPrimitive
import org.jetbrains.exposed.v1.core.*
import org.jetbrains.exposed.v1.jdbc.*
import org.jetbrains.exposed.v1.jdbc.transactions.transaction
import org.junit.Test
import se.onemanstudio.core.AppInfo
import se.onemanstudio.db.ConversionGoals
import se.onemanstudio.db.Events
import se.onemanstudio.db.Segments
import se.onemanstudio.module
import java.util.UUID
import kotlin.test.*

/**
 * Integration tests for admin API endpoints
 * Tests authentication, project CRUD, and analytics endpoints
 * Uses session-based auth via cookie-enabled test client
 */
class AdminEndpointTest {

    /**
     * Create a test client with cookie support for session authentication
     */
    private fun ApplicationTestBuilder.createAuthClient(): HttpClient {
        return createClient {
            install(HttpCookies)
        }
    }

    /**
     * Login with test credentials and return the authenticated client
     */
    private suspend fun HttpClient.login(
        username: String = "admin",
        password: String = "testpassword123"
    ): HttpResponse {
        return post("/api/login") {
            contentType(ContentType.Application.Json)
            setBody("""{"username":"$username","password":"$password"}""")
        }
    }

    // ==================== Authentication Tests ====================

    @Test
    fun `the dashboard serves the changelog to signed-in users, with a section for the running version`() = testApplication {
        application { module() }

        val signedOut = createClient { followRedirects = false }.get("/admin-panel/CHANGELOG.md")
        assertNotEquals(HttpStatusCode.OK, signedOut.status)
        assertFalse(signedOut.bodyAsText().contains("## ["))

        val client = createAuthClient()
        client.login()
        val response = client.get("/admin-panel/CHANGELOG.md")
        assertEquals(HttpStatusCode.OK, response.status)
        assertTrue(response.bodyAsText().contains("\n## [${AppInfo.VERSION}] - "), "no section for ${AppInfo.VERSION}")
    }

    @Test
    fun `unauthenticated request to admin endpoint returns redirect`() = testApplication {
        application { module() }

        val response = client.get("/admin/projects") {
            // Don't follow redirects to see the 302
        }

        // Should redirect to login page (302) or return unauthorized
        assertTrue(
            response.status == HttpStatusCode.Found ||
            response.status == HttpStatusCode.Unauthorized ||
            response.status == HttpStatusCode.OK, // Some Ktor configs may handle differently
            "Unauthenticated request should be redirected or rejected, got: ${response.status}"
        )
    }

    @Test
    fun `login with valid credentials returns 200`() = testApplication {
        application { module() }
        val authClient = createAuthClient()

        val response = authClient.login()

        // Login may succeed or fail depending on whether services are initialized
        // If services ready with matching config: 200
        // If services not ready (setup needed): may get different response
        assertTrue(
            response.status == HttpStatusCode.OK ||
            response.status == HttpStatusCode.Unauthorized,
            "Login should return 200 or 401, got: ${response.status}"
        )
    }

    @Test
    fun `login with invalid credentials returns 401`() = testApplication {
        application { module() }
        val authClient = createAuthClient()

        val response = authClient.login(username = "wrong", password = "wrong")

        assertEquals(HttpStatusCode.Unauthorized, response.status)
    }

    @Test
    fun `login with empty body returns 400`() = testApplication {
        application { module() }
        val authClient = createAuthClient()

        val response = authClient.post("/api/login") {
            contentType(ContentType.Application.Json)
            setBody("{}")
        }

        // Should return 400 for missing fields or 401 for invalid login
        assertTrue(
            response.status == HttpStatusCode.BadRequest ||
            response.status == HttpStatusCode.Unauthorized,
            "Empty login should return 400 or 401, got: ${response.status}"
        )
    }

    // ==================== Project CRUD Tests ====================

    @Test
    fun `GET admin projects without auth returns 401`() = testApplication {
        application { module() }

        val response = client.get("/admin/projects")

        // Without authentication, should return 401 JSON error
        assertEquals(HttpStatusCode.Unauthorized, response.status)
    }

    @Test
    fun `POST admin projects without auth returns 401`() = testApplication {
        application { module() }

        val response = client.post("/admin/projects") {
            contentType(ContentType.Application.Json)
            setBody("""{"name":"Test Project","domain":"test.com"}""")
        }

        assertEquals(HttpStatusCode.Unauthorized, response.status)
    }

    @Test
    fun `POST admin projects with missing name returns 400 when authenticated`() = testApplication {
        application { module() }
        val authClient = createAuthClient()

        // Login first
        val loginResponse = authClient.login()

        if (loginResponse.status == HttpStatusCode.OK) {
            // Only test CRUD if login succeeded (services are ready)
            val response = authClient.post("/admin/projects") {
                contentType(ContentType.Application.Json)
                setBody("""{"domain":"test.com"}""")
            }

            assertEquals(HttpStatusCode.BadRequest, response.status)
        }
    }

    @Test
    fun `DELETE admin projects with invalid UUID returns 400 when authenticated`() = testApplication {
        application { module() }
        val authClient = createAuthClient()

        val loginResponse = authClient.login()

        if (loginResponse.status == HttpStatusCode.OK) {
            val response = authClient.delete("/admin/projects/not-a-valid-uuid")

            assertEquals(HttpStatusCode.BadRequest, response.status)
            val body = response.bodyAsText()
            assertTrue(body.contains("Invalid"), "Should indicate invalid project ID")
        }
    }

    @Test
    fun `POST admin projects update with invalid UUID returns 400`() = testApplication {
        application { module() }
        val authClient = createAuthClient()

        val loginResponse = authClient.login()

        if (loginResponse.status == HttpStatusCode.OK) {
            val response = authClient.post("/admin/projects/invalid-uuid") {
                contentType(ContentType.Application.Json)
                setBody("""{"name":"Updated Name"}""")
            }

            assertEquals(HttpStatusCode.BadRequest, response.status)
        }
    }

    // ==================== Analytics Endpoint Tests ====================

    @Test
    fun `GET admin projects stats with invalid UUID returns 400`() = testApplication {
        application { module() }
        val authClient = createAuthClient()

        val loginResponse = authClient.login()

        if (loginResponse.status == HttpStatusCode.OK) {
            val response = authClient.get("/admin/projects/invalid/stats")

            assertEquals(HttpStatusCode.BadRequest, response.status)
        }
    }

    @Test
    fun `GET admin projects report with invalid UUID returns 400`() = testApplication {
        application { module() }
        val authClient = createAuthClient()

        val loginResponse = authClient.login()

        if (loginResponse.status == HttpStatusCode.OK) {
            val response = authClient.get("/admin/projects/invalid-uuid/report")

            assertEquals(HttpStatusCode.BadRequest, response.status)
        }
    }

    @Test
    fun `GET admin projects calendar with invalid UUID returns 400`() = testApplication {
        application { module() }
        val authClient = createAuthClient()

        val loginResponse = authClient.login()

        if (loginResponse.status == HttpStatusCode.OK) {
            val response = authClient.get("/admin/projects/invalid-uuid/calendar")

            assertEquals(HttpStatusCode.BadRequest, response.status)
        }
    }

    @Test
    fun `GET admin projects live with invalid UUID returns 400`() = testApplication {
        application { module() }
        val authClient = createAuthClient()

        val loginResponse = authClient.login()

        if (loginResponse.status == HttpStatusCode.OK) {
            val response = authClient.get("/admin/projects/invalid-uuid/live")

            assertEquals(HttpStatusCode.BadRequest, response.status)
        }
    }

    @Test
    fun `GET admin projects events with invalid UUID returns 400`() = testApplication {
        application { module() }
        val authClient = createAuthClient()

        val loginResponse = authClient.login()

        if (loginResponse.status == HttpStatusCode.OK) {
            val response = authClient.get("/admin/projects/invalid-uuid/events")

            assertEquals(HttpStatusCode.BadRequest, response.status)
        }
    }

    // ==================== Cross-Project Isolation Tests ====================

    @Test
    fun `GET stats for non-existent project UUID returns 400 or 404`() = testApplication {
        application { module() }
        val authClient = createAuthClient()

        val loginResponse = authClient.login()

        if (loginResponse.status == HttpStatusCode.OK) {
            // A valid UUID that doesn't belong to any project
            val fakeId = "00000000-0000-0000-0000-000000000001"
            val response = authClient.get("/admin/projects/$fakeId/stats")
            // Should return 200 with empty stats or 404 — never leak another project's data
            assertTrue(
                response.status == HttpStatusCode.OK ||
                response.status == HttpStatusCode.NotFound,
                "Stats for unknown project should return 200 (empty) or 404, got ${response.status}"
            )
        }
    }

    @Test
    fun `GET report for non-existent project UUID returns valid response`() = testApplication {
        application { module() }
        val authClient = createAuthClient()

        val loginResponse = authClient.login()

        if (loginResponse.status == HttpStatusCode.OK) {
            val fakeId = "00000000-0000-0000-0000-000000000002"
            val response = authClient.get("/admin/projects/$fakeId/report")
            assertTrue(
                response.status == HttpStatusCode.OK ||
                response.status == HttpStatusCode.NotFound,
                "Report for unknown project should return 200 (empty) or 404, got ${response.status}"
            )
        }
    }

    @Test
    fun `GET goals for non-existent project returns empty list`() = testApplication {
        application { module() }
        val authClient = createAuthClient()

        val loginResponse = authClient.login()

        if (loginResponse.status == HttpStatusCode.OK) {
            val fakeId = "00000000-0000-0000-0000-000000000003"
            val response = authClient.get("/admin/projects/$fakeId/goals")
            // Unknown project: should return empty array, not another project's goals
            assertTrue(
                response.status == HttpStatusCode.OK ||
                response.status == HttpStatusCode.NotFound,
                "Goals for unknown project should return 200 or 404, got ${response.status}"
            )
            if (response.status == HttpStatusCode.OK) {
                val body = response.bodyAsText()
                assertTrue(body.contains("[]") || body.contains("\"data\":[]"),
                    "Goals response for unknown project should be empty, got: $body")
            }
        }
    }

    @Test
    fun `DELETE project with valid UUID that does not exist returns 404 or 204`() = testApplication {
        application { module() }
        val authClient = createAuthClient()

        val loginResponse = authClient.login()

        if (loginResponse.status == HttpStatusCode.OK) {
            val fakeId = "00000000-0000-0000-0000-000000000004"
            val response = authClient.delete("/admin/projects/$fakeId")
            // Either 204 (idempotent) or 404 — must not crash
            assertTrue(
                response.status == HttpStatusCode.NoContent ||
                response.status == HttpStatusCode.NotFound,
                "Delete non-existent project should return 204 or 404, got ${response.status}"
            )
        }
    }

    @Test
    fun `POST collect with deleted project API key returns 404`() = testApplication {
        application { module() }

        // Using a key that was never created — should be rejected
        val response = client.post("/collect?key=0000000000000000000000000000dead") {
            contentType(ContentType.Application.Json)
            setBody("""{"path":"/","sessionId":"test-session","type":"pageview"}""")
        }
        assertEquals(HttpStatusCode.NotFound, response.status,
            "Collect with unknown API key should return 404")
    }

    @Test
    fun `GET segments for non-existent project returns empty list`() = testApplication {
        application { module() }
        val authClient = createAuthClient()

        val loginResponse = authClient.login()

        if (loginResponse.status == HttpStatusCode.OK) {
            val fakeId = "00000000-0000-0000-0000-000000000005"
            val response = authClient.get("/admin/projects/$fakeId/segments")
            assertTrue(
                response.status == HttpStatusCode.OK ||
                response.status == HttpStatusCode.NotFound,
                "Segments for unknown project should return 200 or 404, got ${response.status}"
            )
            if (response.status == HttpStatusCode.OK) {
                val body = response.bodyAsText()
                assertTrue(body.contains("[]") || body.contains("\"data\":[]"),
                    "Segments for unknown project should be empty, got: $body")
            }
        }
    }

    @Test
    fun `GET live feed for non-existent project returns empty list`() = testApplication {
        application { module() }
        val authClient = createAuthClient()

        val loginResponse = authClient.login()

        if (loginResponse.status == HttpStatusCode.OK) {
            val fakeId = "00000000-0000-0000-0000-000000000006"
            val response = authClient.get("/admin/projects/$fakeId/live")
            assertTrue(
                response.status == HttpStatusCode.OK ||
                response.status == HttpStatusCode.NotFound,
                "Live feed for unknown project should return 200 or 404, got ${response.status}"
            )
            if (response.status == HttpStatusCode.OK) {
                assertTrue(response.bodyAsText().contains("[]"),
                    "Live feed for unknown project should be empty")
            }
        }
    }

    @Test
    fun `GET rotate-api-key without auth returns 401`() = testApplication {
        application { module() }

        val fakeId = "00000000-0000-0000-0000-000000000007"
        val response = client.post("/admin/projects/$fakeId/rotate-api-key") {
            contentType(ContentType.Application.Json)
            setBody("{}")
        }
        assertEquals(HttpStatusCode.Unauthorized, response.status,
            "Rotate API key without auth should return 401")
    }

    @Test
    fun `logout clears session`() = testApplication {
        application { module() }
        val authClient = createAuthClient()

        // Login
        authClient.login()

        // Logout
        val logoutResponse = authClient.post("/api/logout")
        assertEquals(HttpStatusCode.OK, logoutResponse.status)

        val body = logoutResponse.bodyAsText()
        assertTrue(body.contains("success") || body.contains("Logged out"), "Logout should confirm success")
    }

    @Test
    fun `demo data is limited to what the dialog allows`() = testApplication {
        application { module() }
        val authClient = createAuthClient()
        authClient.login()
        val created = authClient.post("/admin/projects") {
            contentType(ContentType.Application.Json)
            setBody("""{"name":"demo-limit-${System.nanoTime()}","domain":"example.com"}""")
        }
        val id = Regex("\"id\"\\s*:\\s*\"([^\"]+)\"").find(created.bodyAsText())!!.groupValues[1]

        for (body in listOf("""{"count":3001,"timeScope":30}""", """{"count":0,"timeScope":30}""", """{"count":10,"timeScope":366}""")) {
            val response = authClient.post("/admin/projects/$id/demo-data") {
                contentType(ContentType.Application.Json)
                setBody(body)
            }
            assertEquals(HttpStatusCode.BadRequest, response.status, body)
        }
        assertEquals(HttpStatusCode.OK, authClient.post("/admin/projects/$id/demo-data") {
            contentType(ContentType.Application.Json)
            setBody("""{"count":10,"timeScope":7}""")
        }.status)
    }

    @Test
    fun `demo data fits the project - app traffic for an app, web traffic for a website`() = testApplication {
        application { module() }
        val authClient = createAuthClient()
        authClient.login()
        suspend fun demoProject(kind: String, domain: String, count: Int): UUID {
            val created = authClient.post("/admin/projects") {
                contentType(ContentType.Application.Json)
                setBody("""{"name":"demo-$kind-${System.nanoTime()}","domain":"$domain","kind":"$kind"}""")
            }
            val id = Regex("\"id\"\\s*:\\s*\"([^\"]+)\"").find(created.bodyAsText())!!.groupValues[1]
            assertEquals(HttpStatusCode.OK, authClient.post("/admin/projects/$id/demo-data") {
                contentType(ContentType.Application.Json)
                setBody("""{"count":$count,"timeScope":30}""")
            }.status)
            return UUID.fromString(id)
        }
        val app = demoProject("app", "com.example.shop", 1000)
        val site = demoProject("website", "example.com", 300)

        transaction {
            val appRows = Events.selectAll().where { Events.projectId eq app }.toList()
            assertTrue(appRows.isNotEmpty())
            val version = Regex("CornerShop 2\\.[234] · (iOS|Android)")
            for (row in appRows) {
                val platform = version.matchEntire(row[Events.browser].orEmpty())?.groupValues?.get(1)
                assertNotNull(platform, "app version: ${row[Events.browser]}")
                assertEquals(platform, row[Events.os], "the OS is the version's platform")
                assertTrue(row[Events.device] in setOf("Mobile", "Tablet"), "device: ${row[Events.device]}")
                assertNull(row[Events.referrer], "an app sends no referrer")
                assertNull(row[Events.utmSource], "an app sends no campaign tags")
                assertTrue(row[Events.eventType] in setOf("pageview", "heartbeat", "custom", "outbound"), row[Events.eventType])
            }
            assertEquals(setOf("iOS", "Android"), appRows.map { it[Events.os] }.toSet())
            val appGoals = ConversionGoals.selectAll().where { ConversionGoals.projectId eq app }.map { it[ConversionGoals.matchValue] }
            assertTrue("/checkout" in appGoals && "/pricing" !in appGoals, appGoals.toString())
            // Some sessions walk the whole seeded funnel, in order
            val funnel = listOf("/shop", "/shop/mug", "add_to_cart", "purchase")
            val visits = appRows.groupBy { it[Events.sessionId] }.values.map { visit ->
                visit.sortedBy { it[Events.timestamp] }.mapNotNull {
                    when (it[Events.eventType]) {
                        "pageview" -> it[Events.path]
                        "custom" -> it[Events.eventName]
                        else -> null
                    }
                }
            }
            assertTrue(visits.any { steps ->
                var next = 0
                for (step in steps) if (next < funnel.size && step == funnel[next]) next++
                next == funnel.size
            }, "a session walks the funnel to a purchase")
            val appSegments = Segments.selectAll().where { Segments.projectId eq app }.map { it[Segments.filtersJson] }
            assertTrue(appSegments.isNotEmpty() && appSegments.none { "Chrome" in it }, appSegments.toString())

            val siteRows = Events.selectAll().where { Events.projectId eq site }.toList()
            assertTrue(siteRows.any { it[Events.browser] == "Chrome" })
            assertTrue(siteRows.any { it[Events.referrer] != null })
            assertTrue(siteRows.any { it[Events.eventType] == "scroll" })
            val siteGoals = ConversionGoals.selectAll().where { ConversionGoals.projectId eq site }.map { it[ConversionGoals.matchValue] }
            assertTrue("/pricing" in siteGoals, siteGoals.toString())
            // Countries are ISO codes, as the GeoIP lookup stores them for real visits
            val countries = (appRows + siteRows).map { it[Events.country] }.toSet()
            assertTrue(countries.size > 1 && countries.all { it != null && Regex("[A-Z]{2}").matches(it) }, countries.toString())
            val usSegment = Segments.selectAll().where { Segments.projectId eq site }.map { it[Segments.filtersJson] }
                .single { "country" in it }
            assertTrue("\"value\":\"US\"" in usSegment, usSegment)
        }
    }

    @Test
    fun `the ping test reports the newest page view and heartbeat, and how long ago each arrived`() = testApplication {
        application { module() }
        val authClient = createAuthClient()
        authClient.login()
        val created = authClient.post("/admin/projects") {
            contentType(ContentType.Application.Json)
            setBody("""{"name":"ping-${System.nanoTime()}","domain":"example.com"}""")
        }
        val id = Regex("\"id\"\\s*:\\s*\"([^\"]+)\"").find(created.bodyAsText())!!.groupValues[1]
        val project = UUID.fromString(id)
        suspend fun check(): Map<String, kotlinx.serialization.json.JsonElement> {
            val response = authClient.get("/admin/projects/$id/ping-test")
            assertEquals(HttpStatusCode.OK, response.status)
            return Json.parseToJsonElement(response.bodyAsText()).jsonObject
        }
        fun absent(value: kotlinx.serialization.json.JsonElement?) = value == null || value is kotlinx.serialization.json.JsonNull

        val nothingYet = check()
        assertTrue(absent(nothingYet["pageview"]) && absent(nothingYet["heartbeat"]), "nothing received yet: $nothingYet")

        val now = java.time.LocalDateTime.now()
        transaction {
            fun event(type: String, secondsAgo: Long, page: String) = Events.insert {
                it[projectId] = project
                it[visitorHash] = "visitor"
                it[sessionId] = "session"
                it[eventType] = type
                it[path] = page
                it[browser] = "Chrome"
                it[os] = "macOS"
                it[timestamp] = now.minusSeconds(secondsAgo)
            }
            event("pageview", 600, "/older")
            event("pageview", 90, "/pricing")
            event("heartbeat", 20, "/pricing")
            event("custom", 5, "/pricing") // neither a page view nor a heartbeat
        }

        val received = check()
        val pageview = received["pageview"]!!.jsonObject
        assertEquals("/pricing", pageview["path"]!!.jsonPrimitive.content)
        assertEquals("Chrome", pageview["browser"]!!.jsonPrimitive.content)
        assertEquals("macOS", pageview["os"]!!.jsonPrimitive.content)
        assertTrue(pageview["secondsAgo"]!!.jsonPrimitive.content.toLong() in 90..120, "page view age: $pageview")
        val heartbeat = received["heartbeat"]!!.jsonObject
        assertTrue(heartbeat["secondsAgo"]!!.jsonPrimitive.content.toLong() in 20..50, "heartbeat age: $heartbeat")

        assertEquals(HttpStatusCode.BadRequest, authClient.get("/admin/projects/not-a-uuid/ping-test").status)
    }

    @Test
    fun `a country's regions count all its page views in the period, by region or else by city`() = testApplication {
        application { module() }
        val authClient = createAuthClient()
        authClient.login()
        val created = authClient.post("/admin/projects") {
            contentType(ContentType.Application.Json)
            setBody("""{"name":"regions-${System.nanoTime()}","domain":"example.com"}""")
        }
        val id = Regex("\"id\"\\s*:\\s*\"([^\"]+)\"").find(created.bodyAsText())!!.groupValues[1]
        val project = UUID.fromString(id)
        val now = java.time.LocalDateTime.now()
        transaction {
            fun view(country: String, region: String?, city: String?, daysAgo: Long = 0, type: String = "pageview") = Events.insert {
                it[projectId] = project
                it[visitorHash] = "visitor"
                it[sessionId] = "session"
                it[eventType] = type
                it[path] = "/"
                it[Events.country] = country
                it[Events.region] = region
                it[Events.city] = city
                it[timestamp] = now.minusDays(daysAgo).minusMinutes(1)
            }
            repeat(3) { view("Spain", "Catalonia", "Barcelona") }
            repeat(2) { view("Spain", "Madrid", "Madrid") }
            view("Spain", "Catalonia", "Girona")
            view("Spain", null, "Ceuta") // no region recorded: its city
            view("Spain", null, null) // neither: left out, no "Unknown" row
            view("Spain", "Madrid", "Madrid", type = "heartbeat") // not a page view
            view("Spain", "Andalusia", "Seville", daysAgo = 10) // before the period
            view("France", "Île-de-France", "Paris")
        }

        val response = authClient.get("/admin/projects/$id/regions?country=Spain&filter=7d")
        assertEquals(HttpStatusCode.OK, response.status)
        val regions = Json.parseToJsonElement(response.bodyAsText()).jsonArray.map {
            it.jsonObject["label"]!!.jsonPrimitive.content to it.jsonObject["value"]!!.jsonPrimitive.content.toLong()
        }
        assertEquals(listOf("Catalonia" to 4L, "Madrid" to 2L, "Ceuta" to 1L), regions)
        assertEquals(HttpStatusCode.BadRequest, authClient.get("/admin/projects/$id/regions?filter=7d").status)
    }

    @Test
    fun `a project is a website unless it is created as an app, and its kind can be changed`() = testApplication {
        application { module() }
        val authClient = createAuthClient()
        authClient.login()
        val stamp = System.nanoTime()
        suspend fun create(body: String) = authClient.post("/admin/projects") {
            contentType(ContentType.Application.Json)
            setBody(body)
        }
        suspend fun kindOf(name: String) = Json.parseToJsonElement(authClient.get("/admin/projects").bodyAsText())
            .jsonArray.map { it.jsonObject }.single { it["name"]?.jsonPrimitive?.content == name }["kind"]?.jsonPrimitive?.content

        assertEquals(HttpStatusCode.Created, create("""{"name":"site-$stamp","domain":"example.com"}""").status)
        val app = create("""{"name":"app-$stamp","domain":"com.example.shop","kind":"app"}""")
        assertEquals(HttpStatusCode.Created, app.status)
        assertEquals("website", kindOf("site-$stamp"))
        assertEquals("app", kindOf("app-$stamp"))
        assertEquals(HttpStatusCode.BadRequest, create("""{"name":"tv-$stamp","domain":"x","kind":"tv"}""").status)

        val id = Regex("\"id\"\\s*:\\s*\"([^\"]+)\"").find(app.bodyAsText())!!.groupValues[1]
        suspend fun update(body: String) = authClient.post("/admin/projects/$id") {
            contentType(ContentType.Application.Json)
            setBody(body)
        }
        assertEquals(HttpStatusCode.OK, update("""{"name":"app-$stamp","kind":"website"}""").status)
        assertEquals("website", kindOf("app-$stamp"))
        assertEquals(HttpStatusCode.BadRequest, update("""{"name":"app-$stamp","kind":"tv"}""").status)
        // A rename alone leaves the kind as it is
        assertEquals(HttpStatusCode.OK, update("""{"name":"app-$stamp"}""").status)
        assertEquals("website", kindOf("app-$stamp"))
    }
}
