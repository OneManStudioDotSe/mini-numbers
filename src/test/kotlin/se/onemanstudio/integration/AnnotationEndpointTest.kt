package se.onemanstudio.integration

import io.ktor.client.*
import io.ktor.client.plugins.cookies.*
import io.ktor.client.request.*
import io.ktor.client.statement.*
import io.ktor.http.*
import io.ktor.server.testing.*
import kotlinx.serialization.json.*
import org.jetbrains.exposed.v1.core.eq
import org.jetbrains.exposed.v1.jdbc.selectAll
import org.jetbrains.exposed.v1.jdbc.transactions.transaction
import org.junit.Test
import se.onemanstudio.db.Annotations
import se.onemanstudio.module
import java.util.UUID
import kotlin.test.*

/** Notes on the views chart: listed by date, added and deleted by admins only, gone with their project. */
class AnnotationEndpointTest {

    private suspend fun HttpClient.login(username: String = "admin", password: String = "testpassword123") =
        post("/api/login") {
            contentType(ContentType.Application.Json)
            setBody("""{"username":"$username","password":"$password"}""")
        }

    private suspend fun HttpClient.newProject(): String {
        val created = post("/admin/projects") {
            contentType(ContentType.Application.Json)
            setBody("""{"name":"notes-${System.nanoTime()}","domain":"notes.example"}""")
        }
        assertEquals(HttpStatusCode.Created, created.status)
        return Json.parseToJsonElement(created.bodyAsText()).jsonObject["id"]!!.jsonPrimitive.content
    }

    private suspend fun HttpClient.addNote(projectId: String, body: String) = post("/admin/projects/$projectId/annotations") {
        contentType(ContentType.Application.Json)
        setBody(body)
    }

    private suspend fun HttpClient.notes(projectId: String): List<JsonObject> =
        Json.parseToJsonElement(get("/admin/projects/$projectId/annotations").bodyAsText()).jsonArray.map { it.jsonObject }

    @Test
    fun `notes are added, listed by date and deleted`() = testApplication {
        application { module() }
        val admin = createClient { install(HttpCookies) }
        assertEquals(HttpStatusCode.OK, admin.login().status)
        val project = admin.newProject()

        val later = admin.addNote(project, """{"date":"2026-12-18","text":"  Launched the pricing page  "}""")
        assertEquals(HttpStatusCode.Created, later.status)
        val created = Json.parseToJsonElement(later.bodyAsText()).jsonObject
        assertEquals("Launched the pricing page", created["text"]!!.jsonPrimitive.content, "trimmed")
        assertEquals(HttpStatusCode.Created, admin.addNote(project, """{"date":"2026-12-01","text":"Newsletter"}""").status)

        val listed = admin.notes(project)
        assertEquals(listOf("2026-12-01", "2026-12-18"), listed.map { it["date"]!!.jsonPrimitive.content })
        assertEquals(listOf("Newsletter", "Launched the pricing page"), listed.map { it["text"]!!.jsonPrimitive.content })

        val id = created["id"]!!.jsonPrimitive.content
        assertEquals(HttpStatusCode.NoContent, admin.delete("/admin/projects/$project/annotations/$id").status)
        assertEquals(HttpStatusCode.NotFound, admin.delete("/admin/projects/$project/annotations/$id").status, "already gone")
        assertEquals(listOf("Newsletter"), admin.notes(project).map { it["text"]!!.jsonPrimitive.content })
    }

    @Test
    fun `a note needs a real date and some text of at most 200 characters`() = testApplication {
        application { module() }
        val admin = createClient { install(HttpCookies) }
        assertEquals(HttpStatusCode.OK, admin.login().status)
        val project = admin.newProject()

        for (body in listOf(
            """{"date":"2026-13-01","text":"No such month"}""",
            """{"date":"20 Dec","text":"Not ISO"}""",
            """{"date":"2026-12-20","text":"   "}""",
            """{"date":"2026-12-20","text":"${"x".repeat(201)}"}""",
            """{"text":"No date"}""",
        )) {
            assertEquals(HttpStatusCode.BadRequest, admin.addNote(project, body).status, body)
        }
        assertEquals(HttpStatusCode.Created, admin.addNote(project, """{"date":"2026-12-20","text":"${"x".repeat(200)}"}""").status)
        val missing = UUID.randomUUID()
        assertEquals(HttpStatusCode.NotFound, admin.addNote(missing.toString(), """{"date":"2026-12-20","text":"Nowhere"}""").status)
    }

    @Test
    fun `a viewer reads the notes but cannot add or delete one, and another project's note cannot be deleted through this one`() =
        testApplication {
            application { module() }
            val admin = createClient { install(HttpCookies) }
            assertEquals(HttpStatusCode.OK, admin.login().status)
            val project = admin.newProject()
            val other = admin.newProject()
            val note = Json.parseToJsonElement(
                admin.addNote(other, """{"date":"2026-12-20","text":"Other project"}""").bodyAsText()
            ).jsonObject["id"]!!.jsonPrimitive.content
            assertEquals(HttpStatusCode.NotFound, admin.delete("/admin/projects/$project/annotations/$note").status)

            val user = "viewer${System.nanoTime()}"
            assertEquals(HttpStatusCode.Created, admin.post("/admin/users") {
                contentType(ContentType.Application.Json)
                setBody("""{"username":"$user","password":"viewerpassword123","role":"viewer"}""")
            }.status)
            val viewer = createClient { install(HttpCookies) }
            assertEquals(HttpStatusCode.OK, viewer.login(user, "viewerpassword123").status)
            assertEquals(1, viewer.notes(other).size)
            assertEquals(HttpStatusCode.Forbidden, viewer.addNote(other, """{"date":"2026-12-20","text":"Viewer"}""").status)
            assertEquals(HttpStatusCode.Forbidden, viewer.delete("/admin/projects/$other/annotations/$note").status)
        }

    @Test
    fun `deleting a project deletes its notes`() = testApplication {
        application { module() }
        val admin = createClient { install(HttpCookies) }
        assertEquals(HttpStatusCode.OK, admin.login().status)
        val project = admin.newProject()
        assertEquals(HttpStatusCode.Created, admin.addNote(project, """{"date":"2026-12-20","text":"Release"}""").status)

        assertEquals(HttpStatusCode.NoContent, admin.delete("/admin/projects/$project").status)
        val left = transaction { Annotations.selectAll().where { Annotations.projectId eq UUID.fromString(project) }.count() }
        assertEquals(0, left)
    }
}
