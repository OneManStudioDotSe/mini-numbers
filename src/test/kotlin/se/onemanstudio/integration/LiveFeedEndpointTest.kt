package se.onemanstudio.integration

import io.ktor.client.plugins.cookies.*
import io.ktor.client.request.*
import io.ktor.client.statement.*
import io.ktor.http.*
import io.ktor.server.testing.*
import kotlinx.serialization.json.*
import org.junit.Test
import se.onemanstudio.module
import kotlin.test.*

/** The Real-Time feed lists what a person did: page views and custom events, not heartbeats, scrolls or clicks. */
class LiveFeedEndpointTest {

    @Test
    fun `the live feed lists page views and custom events with their names, and leaves out the rest`() = testApplication {
        application { module() }
        val admin = createClient { install(HttpCookies) }
        assertEquals(HttpStatusCode.OK, admin.post("/api/login") {
            contentType(ContentType.Application.Json)
            setBody("""{"username":"admin","password":"testpassword123"}""")
        }.status)
        val name = "live-${System.nanoTime()}"
        val created = admin.post("/admin/projects") {
            contentType(ContentType.Application.Json)
            setBody("""{"name":"$name","domain":"live.example"}""")
        }
        assertEquals(HttpStatusCode.Created, created.status)
        val projectId = Json.parseToJsonElement(created.bodyAsText()).jsonObject["id"]!!.jsonPrimitive.content
        val projects = Json.parseToJsonElement(admin.get("/admin/projects").bodyAsText()).let {
            (it as? JsonArray) ?: it.jsonObject["items"]?.jsonArray ?: it.jsonObject["data"]!!.jsonArray
        }
        val apiKey = projects.map { it.jsonObject }.single { it["id"]!!.jsonPrimitive.content == projectId }["apiKey"]!!
            .jsonPrimitive.content

        for (event in listOf(
            """{"path":"/","sessionId":"live-1","type":"pageview"}""",
            """{"path":"/","sessionId":"live-1","type":"heartbeat"}""",
            """{"path":"/","sessionId":"live-1","type":"scroll","scrollDepth":50}""",
            """{"path":"/pricing","sessionId":"live-1","type":"pageview"}""",
            """{"path":"/pricing","sessionId":"live-1","type":"outbound","eventName":"example.com","targetUrl":"https://example.com/"}""",
            """{"path":"/pricing","sessionId":"live-1","type":"custom","eventName":"signup"}""",
            """{"path":"/pricing","sessionId":"live-1","type":"heartbeat"}""",
        )) {
            assertEquals(HttpStatusCode.Accepted, client.post("/collect") {
                header("X-Project-Key", apiKey)
                contentType(ContentType.Application.Json)
                setBody(event)
            }.status, event)
        }

        val feed = Json.parseToJsonElement(admin.get("/admin/projects/$projectId/live").bodyAsText()).jsonArray.map { it.jsonObject }
        val rows = feed.map { "${it["path"]!!.jsonPrimitive.content} ${it["eventName"]?.jsonPrimitive?.contentOrNull}" }
        assertEquals(listOf("/pricing signup", "/pricing null", "/ null"), rows, "newest first")
    }
}
