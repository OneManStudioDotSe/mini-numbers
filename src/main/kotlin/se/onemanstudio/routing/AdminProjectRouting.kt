package se.onemanstudio.routing

import io.ktor.http.*
import io.ktor.server.application.*
import io.ktor.server.plugins.*
import io.ktor.server.request.*
import io.ktor.server.response.*
import io.ktor.server.routing.*
import kotlinx.serialization.json.buildJsonObject
import kotlinx.serialization.json.put
import org.jetbrains.exposed.v1.core.*
import org.jetbrains.exposed.v1.jdbc.*
import org.jetbrains.exposed.v1.jdbc.transactions.transaction
import se.onemanstudio.api.models.ApiError
import se.onemanstudio.api.models.page
import se.onemanstudio.api.models.dashboard.ProjectStats
import se.onemanstudio.api.models.dashboard.TopPage
import se.onemanstudio.api.models.dashboard.VisitSnippet
import se.onemanstudio.api.models.widget.WidgetAccess
import se.onemanstudio.core.models.UserRole
import se.onemanstudio.core.models.UserSession
import se.onemanstudio.middleware.getUserRole
import se.onemanstudio.db.*
import se.onemanstudio.middleware.QueryCache
import se.onemanstudio.middleware.WidgetCache
import se.onemanstudio.middleware.requireRole
import java.time.LocalDateTime
import java.util.UUID

import se.onemanstudio.api.models.admin.DemoDataRequest
import se.onemanstudio.api.models.admin.DemoDataResponse
import se.onemanstudio.utils.getCurrentPeriod
import se.onemanstudio.utils.reportScope
import se.onemanstudio.utils.toApiString
import se.onemanstudio.utils.nowApiString


/** Same limits as the demo-data dialog (`admin.html`). */
private const val MAX_DEMO_EVENTS = 3000
private const val MAX_DEMO_DAYS = 365

fun Route.adminProjectRoutes() {
    // List all projects (with pagination)
    get("/projects") {
        val userRole = call.getUserRole()
        val page = call.request.queryParameters["page"]?.toIntOrNull()?.coerceAtLeast(0)
        val limit = call.request.queryParameters["limit"]?.toIntOrNull()?.coerceAtLeast(1)

        val allProjects = transaction {
            Projects.selectAll().map {
                mutableMapOf(
                    "id" to it[Projects.id].toString(),
                    "name" to it[Projects.name],
                    "domain" to it[Projects.domain],
                    "kind" to it[Projects.kind]
                ).apply {
                    // SECURITY FIX: Hide API key from viewers
                    if (userRole == UserRole.ADMIN) {
                        this["apiKey"] = it[Projects.apiKey]
                    } else {
                        this["apiKey"] = "********"
                    }
                }
            }
        }

        // If pagination params provided, return paginated response
        if (page != null && limit != null) {
            call.respond(allProjects.page(page, limit))
        } else {
            // Backward compatible: return flat array
            call.respond(allProjects)
        }
    }

    // Create a new project
    post("/projects") {
        if (!call.requireRole(UserRole.ADMIN)) return@post
        val params = call.receive<Map<String, String>>()
        val newName = params["name"] ?: return@post call.respond(HttpStatusCode.BadRequest,
            ApiError.badRequest("Project name is required"))
        val newDomain = params["domain"] ?: return@post call.respond(HttpStatusCode.BadRequest,
            ApiError.badRequest("Project domain is required"))
        val newKind = params["kind"] ?: PROJECT_KINDS.first()
        if (newKind !in PROJECT_KINDS) {
            return@post call.respond(HttpStatusCode.BadRequest, ApiError.badRequest("Project kind must be website or app"))
        }

        // Always generate API key server-side for security
        val resolvedApiKey = UUID.randomUUID().toString().replace("-", "")

        // Normalize domain: strip protocol, www prefix, trailing slashes
        val normalizedDomain = newDomain
            .removePrefix("https://").removePrefix("http://")
            .removePrefix("www.")
            .trimEnd('/')

        val projectId = UUID.randomUUID()
        transaction {
            Projects.insert {
                it[id] = projectId
                it[name] = newName
                it[domain] = normalizedDomain
                it[kind] = newKind
                it[apiKey] = resolvedApiKey
            }
        }
        call.respond(HttpStatusCode.Created, buildJsonObject {
            put("id", projectId.toString())
            put("apiKey", resolvedApiKey)
            put("success", true)
        })
    }

    // Update a project
    post("/projects/{id}") {
        if (!call.requireRole(UserRole.ADMIN)) return@post
        val uuid = safeParseUUID(call.parameters["id"])
            ?: return@post call.respond(HttpStatusCode.BadRequest,
                ApiError.badRequest("Invalid or missing project ID"))

        val updates = call.receive<Map<String, String>>()
        val newName = updates["name"]?.trim()

        if (newName.isNullOrBlank()) {
            return@post call.respond(HttpStatusCode.BadRequest,
                ApiError.badRequest("Project name is required"))
        }
        val newKind = updates["kind"]
        if (newKind != null && newKind !in PROJECT_KINDS) {
            return@post call.respond(HttpStatusCode.BadRequest, ApiError.badRequest("Project kind must be website or app"))
        }

        transaction {
            Projects.update({ Projects.id eq uuid }) {
                it[name] = newName
                if (newKind != null) it[kind] = newKind
            }
        }
        call.respond(HttpStatusCode.OK, buildJsonObject { put("success", true) })
    }

    // Delete a project
    delete("/projects/{id}") {
        if (!call.requireRole(UserRole.ADMIN)) return@delete
        val uuid = safeParseUUID(call.parameters["id"])
            ?: return@delete call.respond(HttpStatusCode.BadRequest,
                ApiError.badRequest("Invalid or missing project ID"))

        try {
            transaction {
                val funnelIds = Funnels.selectAll().where { Funnels.projectId eq uuid }
                    .map { it[Funnels.id] }
                if (funnelIds.isNotEmpty()) {
                    FunnelSteps.deleteWhere { FunnelSteps.funnelId inList funnelIds }
                }
                Funnels.deleteWhere { Funnels.projectId eq uuid }
                ConversionGoals.deleteWhere { ConversionGoals.projectId eq uuid }
                Segments.deleteWhere { Segments.projectId eq uuid }
                EmailReports.deleteWhere { EmailReports.projectId eq uuid }
                Annotations.deleteWhere { Annotations.projectId eq uuid }
                Events.deleteWhere { Events.projectId eq uuid }
                BotHits.deleteWhere { BotHits.projectId eq uuid }
                Projects.deleteWhere { Projects.id eq uuid }
            }
            QueryCache.invalidateProject(uuid.toString())
            WidgetCache.invalidateProject(uuid.toString())
            call.respond(HttpStatusCode.NoContent)
        } catch (@Suppress("TooGenericExceptionCaught") e: Exception) {
            call.application.environment.log.error("Failed to delete project $uuid: ${e.message}", e)
            call.respond(HttpStatusCode.InternalServerError,
                ApiError.internalError("Failed to delete project"))
        }
    }

    // Rotate API key for a project
    post("/projects/{id}/rotate-api-key") {
        if (!call.requireRole(UserRole.ADMIN)) return@post
        val uuid = safeParseUUID(call.parameters["id"])
            ?: return@post call.respond(HttpStatusCode.BadRequest,
                ApiError.badRequest("Invalid or missing project ID"))

        val newKey = java.security.SecureRandom().let { rng ->
            val bytes = ByteArray(32)
            rng.nextBytes(bytes)
            bytes.joinToString("") { "%02x".format(it) }
        }

        val updated = transaction {
            Projects.update({ Projects.id eq uuid }) {
                it[apiKey] = newKey
            } > 0
        }

        if (!updated) {
            return@post call.respond(HttpStatusCode.NotFound, ApiError.notFound("Project not found"))
        }

        QueryCache.invalidateProject(uuid.toString())
        WidgetCache.invalidateProject(uuid.toString())
        call.respond(buildJsonObject { put("apiKey", newKey) })
    }

    // Widgets: whether this project's public key may read the /widget endpoints (off until switched on per project)
    get("/projects/{id}/widgets") {
        val uuid = safeParseUUID(call.parameters["id"])
            ?: return@get call.respond(HttpStatusCode.BadRequest,
                ApiError.badRequest("Invalid or missing project ID"))
        val enabled = transaction {
            Projects.selectAll().where { Projects.id eq uuid }.singleOrNull()?.get(Projects.widgetsEnabled)
        } ?: return@get call.respond(HttpStatusCode.NotFound, ApiError.notFound("Project not found"))
        call.respond(WidgetAccess(enabled))
    }

    put("/projects/{id}/widgets") {
        if (!call.requireRole(UserRole.ADMIN)) return@put
        val uuid = safeParseUUID(call.parameters["id"])
            ?: return@put call.respond(HttpStatusCode.BadRequest,
                ApiError.badRequest("Invalid or missing project ID"))
        val request = try {
            call.receive<WidgetAccess>()
        } catch (_: io.ktor.server.plugins.ContentTransformationException) {
            return@put call.respond(HttpStatusCode.BadRequest, ApiError.badRequest("Invalid request body"))
        }
        val updated = transaction {
            Projects.update({ Projects.id eq uuid }) { it[widgetsEnabled] = request.enabled } > 0
        }
        if (!updated) {
            return@put call.respond(HttpStatusCode.NotFound, ApiError.notFound("Project not found"))
        }
        WidgetCache.invalidateProject(uuid.toString())
        call.respond(request)
    }

    // Get stats for a specific project
    get("/projects/{id}/stats") {
        val pid = safeParseUUID(call.parameters["id"])
            ?: return@get call.respond(HttpStatusCode.BadRequest,
                ApiError.badRequest("Invalid or missing project ID"))

        val stats = QueryCache.getOrCompute("$pid:stats") {
            transaction {
                val totalViews = Events.selectAll()
                    .where { (Events.projectId eq pid) and (Events.eventType eq "pageview") }.count()
                val uniqueVisitors = Events.select(Events.visitorHash)
                    .where { Events.projectId eq pid }
                    .withDistinct()
                    .count()
                val topPages = Events.select(Events.path, Events.path.count())
                    .where { (Events.projectId eq pid) and (Events.eventType eq "pageview") }
                    .groupBy(Events.path)
                    .orderBy(Events.path.count(), SortOrder.DESC)
                    .limit(5)
                    .map { TopPage(path = it[Events.path], count = it[Events.path.count()]) }

                ProjectStats(totalViews = totalViews, uniqueVisitors = uniqueVisitors, topPages = topPages)
            }
        }
        call.respond(stats)
    }

    // Live activity of a project: page views and custom events (heartbeats, scrolls and clicks would crowd them out)
    get("/projects/{id}/live") {
        val id = safeParseUUID(call.parameters["id"])
            ?: return@get call.respond(HttpStatusCode.BadRequest,
                ApiError.badRequest("Invalid or missing project ID"))
        val fiveMinutesAgo = LocalDateTime.now().minusMinutes(5)

        val liveData = transaction {
            Events.selectAll()
                .where {
                    (Events.projectId eq id) and (Events.timestamp greaterEq fiveMinutesAgo) and
                        (Events.eventType inList listOf("pageview", "custom"))
                }
                .orderBy(Events.timestamp to SortOrder.DESC, Events.id to SortOrder.DESC)
                .limit(20)
                .map {
                    val name = it[Events.eventName].takeIf { _ -> it[Events.eventType] == "custom" }
                    VisitSnippet(it[Events.path], it[Events.timestamp].toApiString(), it[Events.city], it[Events.country], name)
                }
        }
        call.respond(liveData)
    }

    // Real-time visitor count (distinct visitors in last 5 minutes)
    get("/projects/{id}/realtime-count") {
        val id = safeParseUUID(call.parameters["id"])
            ?: return@get call.respond(HttpStatusCode.BadRequest,
                ApiError.badRequest("Invalid or missing project ID"))
        val fiveMinutesAgo = LocalDateTime.now().minusMinutes(5)

        val count = transaction {
            Events.select(Events.visitorHash)
                .where {
                    (Events.projectId eq id) and
                            (Events.timestamp greaterEq fiveMinutesAgo)
                }
                .withDistinct()
                .count()
        }
        call.respond(buildJsonObject {
            put("activeVisitors", count)
            put("timestamp", nowApiString())
        })
    }

    // Globe visualization data
    get("/projects/{id}/globe") {
        val id = safeParseUUID(call.parameters["id"])
            ?: return@get call.respond(HttpStatusCode.BadRequest,
                ApiError.badRequest("Invalid or missing project ID"))

        val range = call.request.queryParameters["range"] ?: "realtime"

        // range=period: the dashboard's own period and Filter by, so the globe shows what the country bars count
        if (range == "period") {
            val filter = call.request.queryParameters["filter"] ?: "7d"
            val dimension = call.request.queryParameters["dimension"]
            val value = call.request.queryParameters["value"]?.take(MAX_COUNTRY_LENGTH)
            val only = reportScope(id, dimension, value)
            val scopeKey = if (only == null) "" else ":$dimension=$value"
            return@get call.respond(QueryCache.getOrCompute("$id:globe:period:$filter$scopeKey") {
                computeGlobeData(id, getCurrentPeriod(filter).first, only)
            })
        }

        val cutoff = when (range) {
            "1m" -> LocalDateTime.now().minusMinutes(1)
            "1h" -> LocalDateTime.now().minusHours(1)
            "1d" -> LocalDateTime.now().minusDays(1)
            else -> LocalDateTime.now().minusMinutes(5) // realtime = last 5 min
        }

        val globeData = if (range == "realtime") {
            computeGlobeData(id, cutoff)
        } else {
            val cacheKey = "$id:globe:$range"
            QueryCache.getOrCompute(cacheKey) {
                computeGlobeData(id, cutoff)
            }
        }
        call.respond(globeData)
    }

    // Data retention dry-run preview
    get("/projects/{id}/retention-preview") {
        val id = safeParseUUID(call.parameters["id"])
            ?: return@get call.respond(HttpStatusCode.BadRequest,
                ApiError.badRequest("Invalid or missing project ID"))

        val days = call.request.queryParameters["days"]?.toIntOrNull()
            ?: return@get call.respond(HttpStatusCode.BadRequest,
                ApiError.badRequest("Query parameter 'days' is required"))

        if (days < 1) {
            return@get call.respond(HttpStatusCode.BadRequest,
                ApiError.badRequest("'days' must be at least 1"))
        }

        val cutoff = LocalDateTime.now().minusDays(days.toLong())

        val (count, oldest) = transaction {
            val toDelete = Events.selectAll()
                .where { (Events.projectId eq id) and (Events.timestamp lessEq cutoff) }
                .count()
            val oldestTs = Events.select(Events.timestamp)
                .where { Events.projectId eq id }
                .orderBy(Events.timestamp, SortOrder.ASC)
                .limit(1)
                .map { it[Events.timestamp].toApiString() }
                .firstOrNull()
            toDelete to oldestTs
        }

        call.respond(buildJsonObject {
            put("eventsToDelete", count)
            if (oldest != null) put("oldestEvent", oldest) else put("oldestEvent", "")
        })
    }

    // Demo data generation
    post("/projects/{id}/demo-data") {
        if (!call.requireRole(UserRole.ADMIN)) return@post
        val id = safeParseUUID(call.parameters["id"])
            ?: return@post call.respond(HttpStatusCode.BadRequest,
                ApiError.badRequest("Invalid or missing project ID"))
        
        val params = call.receive<DemoDataRequest>()
        val count = params.count
        val timeScope = params.timeScope
        if (count !in 1..MAX_DEMO_EVENTS || timeScope !in 1..MAX_DEMO_DAYS) {
            return@post call.respond(HttpStatusCode.BadRequest,
                ApiError.badRequest("count must be 1-$MAX_DEMO_EVENTS and timeScope 1-$MAX_DEMO_DAYS days"))
        }
        
        try {
            // An app's demo data is app traffic: screens, app versions, no referrers
            val app = transaction { Projects.selectAll().where { Projects.id eq id }.singleOrNull()?.get(Projects.kind) } == "app"
            // Also seed goals, funnels and segments for a better demo experience
            seedDemoGoalsFunnelsSegments(id, app)
            
            val generated = generateDemoData(id, count, timeScope, app)
            QueryCache.invalidateProject(id.toString())
            WidgetCache.invalidateProject(id.toString())
            
            call.respond(DemoDataResponse(generated = generated))
        } catch (@Suppress("TooGenericExceptionCaught") e: Exception) {
            call.application.environment.log.error("Demo data generation failed for project $id: ${e.message}", e)
            call.respond(HttpStatusCode.InternalServerError,
                ApiError.internalError("Failed to generate demo data: ${e.message}"))
        }
    }
}
