package se.onemanstudio.integration

import io.ktor.client.*
import io.ktor.client.plugins.cookies.*
import io.ktor.client.request.*
import io.ktor.client.statement.*
import io.ktor.http.*
import io.ktor.server.testing.*
import org.jetbrains.exposed.v1.core.eq
import org.jetbrains.exposed.v1.jdbc.selectAll
import org.jetbrains.exposed.v1.jdbc.update
import org.junit.Test
import se.onemanstudio.module
import kotlin.test.*

/**
 * Integration tests for email report API endpoints
 * Tests CRUD operations, validation, and SMTP status
 */
class EmailReportEndpointTest {

    private fun ApplicationTestBuilder.createAuthClient(): HttpClient {
        return createClient {
            install(HttpCookies)
        }
    }

    private suspend fun HttpClient.login(
        username: String = "admin",
        password: String = "testpassword123"
    ): HttpResponse {
        return post("/api/login") {
            contentType(ContentType.Application.Json)
            setBody("""{"username":"$username","password":"$password"}""")
        }
    }

    private suspend fun HttpClient.createTestProject(name: String, domain: String): String? {
        val response = post("/admin/projects") {
            contentType(ContentType.Application.Json)
            setBody("""{"name":"$name","domain":"$domain"}""")
        }
        if (response.status != HttpStatusCode.Created) return null
        return Regex(""""id"\s*:\s*"([^"]+)"""").find(response.bodyAsText())?.groupValues?.get(1)
    }

    @Test
    fun `create email report with invalid email returns 400`() = testApplication {
        application { module() }
        val authClient = createAuthClient()
        assertEquals(HttpStatusCode.OK, authClient.login().status, "login")

        val projectId = assertNotNull(authClient.createTestProject("Email Test 1", "email-test1.com"), "projectId")

        val response = authClient.post("/admin/projects/$projectId/email-reports") {
            contentType(ContentType.Application.Json)
            setBody("""{"recipientEmail":"not-an-email","schedule":"WEEKLY"}""")
        }

        assertEquals(HttpStatusCode.BadRequest, response.status)
        assertTrue(response.bodyAsText().contains("email", ignoreCase = true))
    }

    @Test
    fun `create email report with blank email returns 400`() = testApplication {
        application { module() }
        val authClient = createAuthClient()
        assertEquals(HttpStatusCode.OK, authClient.login().status, "login")

        val projectId = assertNotNull(authClient.createTestProject("Email Test 2", "email-test2.com"), "projectId")

        val response = authClient.post("/admin/projects/$projectId/email-reports") {
            contentType(ContentType.Application.Json)
            setBody("""{"recipientEmail":"","schedule":"WEEKLY"}""")
        }

        assertEquals(HttpStatusCode.BadRequest, response.status)
    }

    @Test
    fun `create email report with invalid schedule returns 400`() = testApplication {
        application { module() }
        val authClient = createAuthClient()
        assertEquals(HttpStatusCode.OK, authClient.login().status, "login")

        val projectId = assertNotNull(authClient.createTestProject("Email Test 3", "email-test3.com"), "projectId")

        val response = authClient.post("/admin/projects/$projectId/email-reports") {
            contentType(ContentType.Application.Json)
            setBody("""{"recipientEmail":"test@example.com","schedule":"BIWEEKLY"}""")
        }

        assertEquals(HttpStatusCode.BadRequest, response.status)
        assertTrue(response.bodyAsText().contains("Schedule"))
    }

    @Test
    fun `create email report with unknown timezone returns 400`() = testApplication {
        application { module() }
        val authClient = createAuthClient()
        assertEquals(HttpStatusCode.OK, authClient.login().status, "login")
        val projectId = assertNotNull(authClient.createTestProject("TZ Test", "tz-test.com"), "projectId")

        val response = authClient.post("/admin/projects/$projectId/email-reports") {
            contentType(ContentType.Application.Json)
            setBody("""{"recipientEmail":"owner@example.com","schedule":"WEEKLY","timezone":"Mars/Olympus"}""")
        }
        assertEquals(HttpStatusCode.BadRequest, response.status)
    }

    @Test
    fun `delete nonexistent email report returns 404`() = testApplication {
        application { module() }
        val authClient = createAuthClient()
        assertEquals(HttpStatusCode.OK, authClient.login().status, "login")

        val projectId = assertNotNull(authClient.createTestProject("Email Test 4", "email-test4.com"), "projectId")

        val response = authClient.delete("/admin/projects/$projectId/email-reports/00000000-0000-0000-0000-000000000000")

        assertEquals(HttpStatusCode.NotFound, response.status)
    }

    @Test
    fun `email report endpoint with invalid project ID returns 400`() = testApplication {
        application { module() }
        val authClient = createAuthClient()
        assertEquals(HttpStatusCode.OK, authClient.login().status, "login")

        val response = authClient.get("/admin/projects/not-a-uuid/email-reports")

        assertEquals(HttpStatusCode.BadRequest, response.status)
    }

    @Test
    fun `smtp status endpoint returns response`() = testApplication {
        application { module() }
        val authClient = createAuthClient()
        assertEquals(HttpStatusCode.OK, authClient.login().status, "login")

        val response = authClient.get("/admin/smtp/status")

        assertEquals(HttpStatusCode.OK, response.status)
        val body = response.bodyAsText()
        assertTrue(body.contains("configured"))
    }

    @Test
    fun `create and list email reports`() = testApplication {
        application { module() }
        val authClient = createAuthClient()
        assertEquals(HttpStatusCode.OK, authClient.login().status, "login")

        val projectId = assertNotNull(authClient.createTestProject("Email Test 5", "email-test5.com"), "projectId")

        // Create a report
        val createResponse = authClient.post("/admin/projects/$projectId/email-reports") {
            contentType(ContentType.Application.Json)
            setBody("""{"recipientEmail":"test@example.com","schedule":"WEEKLY","sendHour":9}""")
        }
        assertEquals(HttpStatusCode.Created, createResponse.status)

        // List reports
        val listResponse = authClient.get("/admin/projects/$projectId/email-reports")
        assertEquals(HttpStatusCode.OK, listResponse.status)
        val body = listResponse.bodyAsText()
        assertTrue(body.contains("test@example.com"))
        assertTrue(body.contains("WEEKLY"))
    }

    @Test
    fun `a report takes exactly one valid address, and an update cannot set an unknown schedule`() = testApplication {
        application { module() }
        val authClient = createAuthClient()
        assertEquals(HttpStatusCode.OK, authClient.login().status, "login")
        val projectId = assertNotNull(authClient.createTestProject("Email Test 7", "email-test7.com"), "projectId")

        suspend fun create(recipient: String) = authClient.post("/admin/projects/$projectId/email-reports") {
            contentType(ContentType.Application.Json)
            setBody("""{"recipientEmail":"$recipient"}""")
        }
        for (bad in listOf("@", "ann@", "@example.com", "ann@example.com,bob@example.com", "Ann <ann@example.com>",
            "ann example@example.com", "a".repeat(320) + "@example.com")) {
            assertEquals(HttpStatusCode.BadRequest, create(bad).status, bad)
        }
        assertEquals("[]", authClient.get("/admin/projects/$projectId/email-reports").bodyAsText(), "nothing was stored")

        val created = create("ann.o'neil+reports@mail.example.com")
        assertEquals(HttpStatusCode.Created, created.status)
        val reportId = assertNotNull(Regex(""""id"\s*:\s*"([^"]+)"""").find(created.bodyAsText())?.groupValues?.get(1))

        suspend fun update(body: String) = authClient.put("/admin/projects/$projectId/email-reports/$reportId") {
            contentType(ContentType.Application.Json)
            setBody(body)
        }.status
        assertEquals(HttpStatusCode.BadRequest, update("""{"schedule":"HOURLY"}"""))
        assertEquals(HttpStatusCode.OK, update("""{"schedule":"daily"}"""))
        val listed = authClient.get("/admin/projects/$projectId/email-reports").bodyAsText()
        assertTrue(listed.contains(""""schedule":"DAILY"""") && !listed.contains("HOURLY"), listed)
    }

    @Test
    fun `update nonexistent email report returns 404`() = testApplication {
        application { module() }
        val authClient = createAuthClient()
        assertEquals(HttpStatusCode.OK, authClient.login().status, "login")

        val projectId = assertNotNull(authClient.createTestProject("Email Test 6", "email-test6.com"), "projectId")

        val response = authClient.put("/admin/projects/$projectId/email-reports/00000000-0000-0000-0000-000000000000") {
            contentType(ContentType.Application.Json)
            setBody("""{"isActive":false}""")
        }

        assertEquals(HttpStatusCode.NotFound, response.status)
    }

    @Test
    fun `a new schedule or a resumed report owes nothing from before the edit, other edits change nothing`() = testApplication {
        application { module() }
        val authClient = createAuthClient()
        assertEquals(HttpStatusCode.OK, authClient.login().status, "login")
        val projectId = assertNotNull(authClient.createTestProject("Email Test 8", "email-test8.com"), "projectId")
        authClient.post("/admin/projects/$projectId/email-reports") {
            contentType(ContentType.Application.Json)
            setBody("""{"recipientEmail":"ann@example.com","schedule":"DAILY","sendHour":3}""")
        }
        val table = se.onemanstudio.db.EmailReports
        val pid = java.util.UUID.fromString(projectId)
        fun row() = org.jetbrains.exposed.v1.jdbc.transactions.transaction {
            table.selectAll().where { table.projectId eq pid }.single()
        }
        val longAgo = java.time.LocalDateTime.now().minusDays(10).withNano(0)
        fun backdate() = org.jetbrains.exposed.v1.jdbc.transactions.transaction {
            table.update({ table.projectId eq pid }) { it[createdAt] = longAgo }
        }
        val id = row()[table.id]
        suspend fun edit(body: String) = assertEquals(HttpStatusCode.OK,
            authClient.put("/admin/projects/$projectId/email-reports/$id") {
                contentType(ContentType.Application.Json); setBody(body)
            }.status, body)
        // The service's own question: is this report owed a send right now?
        fun owed(): Boolean {
            val r = row()
            val zone = java.time.ZoneId.of(r[table.timezone])
            val created = r[table.createdAt].atZone(java.time.ZoneId.systemDefault()).withZoneSameInstant(zone)
                .truncatedTo(java.time.temporal.ChronoUnit.HOURS).toInstant()
            return se.onemanstudio.services.EmailService.isDue(r[table.schedule], r[table.sendHour], r[table.sendDay],
                null, java.time.ZonedDateTime.now(zone), created)
        }
        // An hour that has already passed today (or yesterday's, just after midnight): always a slot in the past
        val passedHour = java.time.ZonedDateTime.now(java.time.ZoneId.of("UTC")).minusHours(2).hour

        backdate(); assertTrue(owed(), "an old report with a passed slot is owed")
        edit("""{"sendHour":$passedHour}""")
        assertTrue(row()[table.createdAt] > longAgo, "a new hour restarts the count")
        assertFalse(owed(), "the hour that already passed is not sent at once")

        backdate(); edit("""{"headerText":"Hello","sendHour":$passedHour}""")
        assertEquals(longAgo, row()[table.createdAt], "the same hour and a new header are not a new schedule")
        assertTrue(owed(), "so what was owed is still owed")

        edit("""{"isActive":false}"""); assertEquals(longAgo, row()[table.createdAt], "pausing changes nothing")
        edit("""{"isActive":true}""")
        assertTrue(row()[table.createdAt] > longAgo, "resuming restarts the count")
        assertFalse(owed(), "a resumed report does not catch up at once")
    }
}
