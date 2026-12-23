package se.onemanstudio.routing

import io.ktor.http.*
import io.ktor.server.application.*
import io.ktor.server.plugins.*
import io.ktor.server.request.*
import io.ktor.server.response.*
import io.ktor.server.routing.*
import kotlinx.serialization.SerializationException
import kotlinx.serialization.json.Json
import kotlinx.serialization.json.buildJsonObject
import kotlinx.serialization.json.put
import org.jetbrains.exposed.v1.core.*
import org.jetbrains.exposed.v1.jdbc.*
import org.jetbrains.exposed.v1.jdbc.transactions.transaction
import se.onemanstudio.api.models.*
import se.onemanstudio.api.models.admin.*
import se.onemanstudio.api.models.dashboard.*
import se.onemanstudio.core.models.UserRole
import se.onemanstudio.db.*
import se.onemanstudio.middleware.QueryCache
import se.onemanstudio.middleware.requireRole
import se.onemanstudio.services.EmailService
import se.onemanstudio.utils.*
import java.time.LocalDateTime
import java.util.UUID
import se.onemanstudio.utils.toApiString
import se.onemanstudio.utils.nowApiString

fun Route.adminFeatureRoutes() {
    // ── Conversion Goals ──────────────────────────────────────────

    get("/projects/{id}/goals") {
        val pid = safeParseUUID(call.parameters["id"])
            ?: return@get call.respond(HttpStatusCode.BadRequest,
                ApiError.badRequest("Invalid or missing project ID"))

        val page = call.request.queryParameters["page"]?.toIntOrNull()?.coerceAtLeast(0)
        val limit = call.request.queryParameters["limit"]?.toIntOrNull()?.coerceAtLeast(1)

        val goals = transaction {
            ConversionGoals.selectAll().where { ConversionGoals.projectId eq pid }
                .orderBy(ConversionGoals.createdAt, SortOrder.DESC)
                .map {
                    GoalResponse(
                        id = it[ConversionGoals.id].toString(),
                        name = it[ConversionGoals.name],
                        goalType = it[ConversionGoals.goalType],
                        matchValue = it[ConversionGoals.matchValue],
                        isActive = it[ConversionGoals.isActive],
                        createdAt = it[ConversionGoals.createdAt].toApiString()
                    )
                }
        }

        if (page != null && limit != null) {
            call.respond(goals.page(page, limit))
        } else {
            call.respond(goals)
        }
    }

    post("/projects/{id}/goals") {
        if (!call.requireRole(UserRole.ADMIN)) return@post
        val pid = safeParseUUID(call.parameters["id"])
            ?: return@post call.respond(HttpStatusCode.BadRequest,
                ApiError.badRequest("Invalid or missing project ID"))

        val request = try {
            call.receive<GoalRequest>()
        } catch (_: io.ktor.server.plugins.ContentTransformationException) {
            return@post call.respond(HttpStatusCode.BadRequest,
                ApiError.badRequest("Invalid request body"))
        }

        if (request.name.isBlank() || request.matchValue.isBlank()) {
            return@post call.respond(HttpStatusCode.BadRequest,
                ApiError.badRequest("Name and match value are required"))
        }

        if (request.goalType !in listOf("url", "event")) {
            return@post call.respond(HttpStatusCode.BadRequest,
                ApiError.badRequest("Goal type must be 'url' or 'event'"))
        }

        val goalId = UUID.randomUUID()
        transaction {
            ConversionGoals.insert {
                it[id] = goalId
                it[projectId] = pid
                it[name] = request.name.trim()
                it[goalType] = request.goalType
                it[matchValue] = request.matchValue.trim()
            }
        }

        call.respond(HttpStatusCode.Created, buildJsonObject {
            put("id", goalId.toString())
            put("success", true)
        })
    }

    put("/projects/{id}/goals/{goalId}") {
        if (!call.requireRole(UserRole.ADMIN)) return@put
        val pid = safeParseUUID(call.parameters["id"])
            ?: return@put call.respond(HttpStatusCode.BadRequest,
                ApiError.badRequest("Invalid or missing project ID"))
        val goalId = safeParseUUID(call.parameters["goalId"])
            ?: return@put call.respond(HttpStatusCode.BadRequest,
                ApiError.badRequest("Invalid or missing goal ID"))

        val updates = call.receive<Map<String, String>>()

        // The same checks as creating a goal
        if (updates["name"]?.isBlank() == true || updates["matchValue"]?.isBlank() == true) {
            return@put call.respond(HttpStatusCode.BadRequest,
                ApiError.badRequest("Name and match value are required"))
        }
        if (updates["goalType"]?.let { it !in listOf("url", "event") } == true) {
            return@put call.respond(HttpStatusCode.BadRequest,
                ApiError.badRequest("Goal type must be 'url' or 'event'"))
        }

        transaction {
            ConversionGoals.update({
                (ConversionGoals.id eq goalId) and (ConversionGoals.projectId eq pid)
            }) {
                updates["name"]?.let { name -> it[ConversionGoals.name] = name.trim() }
                updates["goalType"]?.let { type -> it[ConversionGoals.goalType] = type }
                updates["matchValue"]?.let { value -> it[ConversionGoals.matchValue] = value.trim() }
                updates["isActive"]?.let { active -> it[ConversionGoals.isActive] = active.toBoolean() }
            }
        }
        call.respond(HttpStatusCode.OK, buildJsonObject { put("success", true) })
    }

    delete("/projects/{id}/goals/{goalId}") {
        if (!call.requireRole(UserRole.ADMIN)) return@delete
        val pid = safeParseUUID(call.parameters["id"])
            ?: return@delete call.respond(HttpStatusCode.BadRequest,
                ApiError.badRequest("Invalid or missing project ID"))
        val goalId = safeParseUUID(call.parameters["goalId"])
            ?: return@delete call.respond(HttpStatusCode.BadRequest,
                ApiError.badRequest("Invalid or missing goal ID"))

        transaction {
            ConversionGoals.deleteWhere {
                (ConversionGoals.id eq goalId) and (ConversionGoals.projectId eq pid)
            }
        }
        call.respond(HttpStatusCode.NoContent)
    }

    get("/projects/{id}/goals/stats") {
        val pid = safeParseUUID(call.parameters["id"])
            ?: return@get call.respond(HttpStatusCode.BadRequest,
                ApiError.badRequest("Invalid or missing project ID"))
        val filter = call.request.queryParameters["filter"] ?: "7d"

        val stats = QueryCache.getOrCompute("$pid:goalstats:$filter") {
            calculateGoalStats(pid, filter)
        }
        call.respond(stats)
    }

    funnelRoutes()
    segmentRoutes()
    emailReportRoutes()
    revenueRoutes()
    annotationRoutes()
}

private fun Route.funnelRoutes() {
    // ── Funnels ──────────────────────────────────────────────────

    get("/projects/{id}/funnels") {
        val pid = safeParseUUID(call.parameters["id"])
            ?: return@get call.respond(HttpStatusCode.BadRequest,
                ApiError.badRequest("Invalid or missing project ID"))

        val page = call.request.queryParameters["page"]?.toIntOrNull()?.coerceAtLeast(0)
        val limit = call.request.queryParameters["limit"]?.toIntOrNull()?.coerceAtLeast(1)

        val funnels = transaction {
            Funnels.selectAll().where { Funnels.projectId eq pid }
                .orderBy(Funnels.createdAt, SortOrder.DESC)
                .map { funnel ->
                    val funnelId = funnel[Funnels.id]
                    val steps = FunnelSteps.selectAll()
                        .where { FunnelSteps.funnelId eq funnelId }
                        .orderBy(FunnelSteps.stepNumber, SortOrder.ASC)
                        .map { step ->
                            FunnelStepResponse(
                                id = step[FunnelSteps.id].toString(),
                                stepNumber = step[FunnelSteps.stepNumber],
                                name = step[FunnelSteps.name],
                                stepType = step[FunnelSteps.stepType],
                                matchValue = step[FunnelSteps.matchValue]
                            )
                        }

                    FunnelResponse(
                        id = funnelId.toString(),
                        name = funnel[Funnels.name],
                        steps = steps,
                        createdAt = funnel[Funnels.createdAt].toApiString()
                    )
                }
        }

        if (page != null && limit != null) {
            call.respond(funnels.page(page, limit))
        } else {
            call.respond(funnels)
        }
    }

    post("/projects/{id}/funnels") {
        if (!call.requireRole(UserRole.ADMIN)) return@post
        val pid = safeParseUUID(call.parameters["id"])
            ?: return@post call.respond(HttpStatusCode.BadRequest,
                ApiError.badRequest("Invalid or missing project ID"))

        val request = call.receiveValidFunnel() ?: return@post

        val funnelId = UUID.randomUUID()
        transaction {
            Funnels.insert {
                it[id] = funnelId
                it[projectId] = pid
                it[name] = request.name.trim()
            }

            insertFunnelSteps(funnelId, request.steps)
        }

        call.respond(HttpStatusCode.Created, buildJsonObject {
            put("id", funnelId.toString())
            put("success", true)
        })
    }

    put("/projects/{id}/funnels/{funnelId}") {
        if (!call.requireRole(UserRole.ADMIN)) return@put
        val pid = safeParseUUID(call.parameters["id"])
            ?: return@put call.respond(HttpStatusCode.BadRequest,
                ApiError.badRequest("Invalid or missing project ID"))
        val funnelId = safeParseUUID(call.parameters["funnelId"])
            ?: return@put call.respond(HttpStatusCode.BadRequest,
                ApiError.badRequest("Invalid or missing funnel ID"))

        val request = call.receiveValidFunnel() ?: return@put

        val updated = transaction {
            val found = Funnels.update({ (Funnels.id eq funnelId) and (Funnels.projectId eq pid) }) {
                it[name] = request.name.trim()
            } > 0
            if (found) {
                FunnelSteps.deleteWhere { FunnelSteps.funnelId eq funnelId }
                insertFunnelSteps(funnelId, request.steps)
            }
            found
        }

        if (updated) {
            call.respond(HttpStatusCode.OK, buildJsonObject { put("success", true) })
        } else {
            call.respond(HttpStatusCode.NotFound, ApiError.notFound("Funnel not found"))
        }
    }

    delete("/projects/{id}/funnels/{funnelId}") {
        if (!call.requireRole(UserRole.ADMIN)) return@delete
        val pid = safeParseUUID(call.parameters["id"])
            ?: return@delete call.respond(HttpStatusCode.BadRequest,
                ApiError.badRequest("Invalid or missing project ID"))
        val funnelId = safeParseUUID(call.parameters["funnelId"])
            ?: return@delete call.respond(HttpStatusCode.BadRequest,
                ApiError.badRequest("Invalid or missing funnel ID"))

        val deleted = transaction {
            // Verify funnel belongs to the project before deleting steps
            val funnelExists = Funnels.selectAll().where {
                (Funnels.id eq funnelId) and (Funnels.projectId eq pid)
            }.count() > 0

            if (funnelExists) {
                FunnelSteps.deleteWhere { FunnelSteps.funnelId eq funnelId }
                Funnels.deleteWhere {
                    (Funnels.id eq funnelId) and (Funnels.projectId eq pid)
                }
            }
            funnelExists
        }

        if (deleted) {
            call.respond(HttpStatusCode.NoContent)
        } else {
            call.respond(HttpStatusCode.NotFound,
                ApiError.notFound("Funnel not found"))
        }
    }

    get("/projects/{id}/funnels/{funnelId}/analysis") {
        val pid = safeParseUUID(call.parameters["id"])
            ?: return@get call.respond(HttpStatusCode.BadRequest,
                ApiError.badRequest("Invalid or missing project ID"))
        val funnelId = safeParseUUID(call.parameters["funnelId"])
            ?: return@get call.respond(HttpStatusCode.BadRequest,
                ApiError.badRequest("Invalid or missing funnel ID"))
        val filter = call.request.queryParameters["filter"] ?: "7d"

        val (start, end) = getCurrentPeriod(filter)
        val analysis = try {
            analyzeFunnel(funnelId, pid, start, end)
        } catch (_: IllegalArgumentException) {
            return@get call.respond(HttpStatusCode.NotFound,
                ApiError.notFound("Funnel not found"))
        }
        call.respond(analysis)
    }

}

private const val MAX_FUNNEL_NAME_LENGTH = 100
private const val MAX_FUNNEL_MATCH_LENGTH = 512
private val FUNNEL_STEP_TYPES = setOf("url", "event")

/** Stores the steps of a funnel in the order given. Call inside a transaction. */
private fun insertFunnelSteps(funnelId: UUID, steps: List<FunnelStepRequest>) {
    steps.forEachIndexed { index, step ->
        FunnelSteps.insert {
            it[id] = UUID.randomUUID()
            it[FunnelSteps.funnelId] = funnelId
            it[stepNumber] = index + 1
            it[name] = step.name.trim()
            it[stepType] = step.stepType
            it[matchValue] = step.matchValue.trim()
        }
    }
}

/** Reads a funnel from the request body; answers 400 and returns null when it is not valid. */
private suspend fun ApplicationCall.receiveValidFunnel(): FunnelRequest? {
    val request = try {
        receive<FunnelRequest>()
    } catch (_: io.ktor.server.plugins.ContentTransformationException) {
        respond(HttpStatusCode.BadRequest, ApiError.badRequest("Invalid request body"))
        return null
    }
    val steps = request.steps.map { it.copy(name = it.name.trim(), matchValue = it.matchValue.trim()) }
    val problem = when {
        request.name.isBlank() -> "Funnel name is required"
        request.name.trim().length > MAX_FUNNEL_NAME_LENGTH ->
            "Funnel name must be at most $MAX_FUNNEL_NAME_LENGTH characters"
        steps.size < 2 -> "Funnel must have at least 2 steps"
        steps.any { it.stepType !in FUNNEL_STEP_TYPES } -> "Step type must be 'url' or 'event'"
        steps.any { it.name.isEmpty() || it.matchValue.isEmpty() } -> "Every step needs a name and a match value"
        steps.any { it.name.length > MAX_FUNNEL_NAME_LENGTH } ->
            "Step names must be at most $MAX_FUNNEL_NAME_LENGTH characters"
        steps.any { it.matchValue.length > MAX_FUNNEL_MATCH_LENGTH } ->
            "Match values must be at most $MAX_FUNNEL_MATCH_LENGTH characters"
        else -> null
    }
    if (problem != null) {
        respond(HttpStatusCode.BadRequest, ApiError.badRequest(problem))
        return null
    }
    return request
}

private fun Route.segmentRoutes() {
    // ── User Segments ─────────────────────────────────────────────

    get("/projects/{id}/segments") {
        val pid = safeParseUUID(call.parameters["id"])
            ?: return@get call.respond(HttpStatusCode.BadRequest,
                ApiError.badRequest("Invalid or missing project ID"))

        val page = call.request.queryParameters["page"]?.toIntOrNull()?.coerceAtLeast(0)
        val limit = call.request.queryParameters["limit"]?.toIntOrNull()?.coerceAtLeast(1)

        val segments = transaction {
            Segments.selectAll().where { Segments.projectId eq pid }
                .orderBy(Segments.createdAt, SortOrder.DESC)
                .map {
                    SegmentResponse(
                        id = it[Segments.id].toString(),
                        name = it[Segments.name],
                        description = it[Segments.description],
                        filters = try {
                            Json.decodeFromString<List<SegmentFilter>>(it[Segments.filtersJson])
                        } catch (_: SerializationException) { emptyList() },
                        createdAt = it[Segments.createdAt].toApiString()
                    )
                }
        }

        if (page != null && limit != null) {
            call.respond(segments.page(page, limit))
        } else {
            call.respond(segments)
        }
    }

    post("/projects/{id}/segments") {
        if (!call.requireRole(UserRole.ADMIN)) return@post
        val pid = safeParseUUID(call.parameters["id"])
            ?: return@post call.respond(HttpStatusCode.BadRequest,
                ApiError.badRequest("Invalid or missing project ID"))

        val request = call.receiveValidSegment() ?: return@post

        val segmentId = UUID.randomUUID()
        transaction {
            Segments.insert {
                it[id] = segmentId
                it[projectId] = pid
                it[name] = request.name.trim()
                it[description] = request.description?.trim()
                it[filtersJson] = Json.encodeToString(
                    kotlinx.serialization.builtins.ListSerializer(SegmentFilter.serializer()),
                    request.filters
                )
            }
        }

        call.respond(HttpStatusCode.Created, buildJsonObject {
            put("id", segmentId.toString())
            put("success", true)
        })
    }

    put("/projects/{id}/segments/{segmentId}") {
        if (!call.requireRole(UserRole.ADMIN)) return@put
        val pid = safeParseUUID(call.parameters["id"])
            ?: return@put call.respond(HttpStatusCode.BadRequest,
                ApiError.badRequest("Invalid or missing project ID"))
        val segmentId = safeParseUUID(call.parameters["segmentId"])
            ?: return@put call.respond(HttpStatusCode.BadRequest,
                ApiError.badRequest("Invalid or missing segment ID"))

        val request = call.receiveValidSegment() ?: return@put

        val updated = transaction {
            Segments.update({ (Segments.id eq segmentId) and (Segments.projectId eq pid) }) {
                it[name] = request.name.trim()
                it[description] = request.description?.trim()
                it[filtersJson] = Json.encodeToString(
                    kotlinx.serialization.builtins.ListSerializer(SegmentFilter.serializer()),
                    request.filters
                )
                it[updatedAt] = java.time.LocalDateTime.now()
            }
        }

        if (updated > 0) {
            call.respond(HttpStatusCode.OK, buildJsonObject { put("success", true) })
        } else {
            call.respond(HttpStatusCode.NotFound, ApiError.notFound("Segment not found"))
        }
    }

    delete("/projects/{id}/segments/{segmentId}") {
        if (!call.requireRole(UserRole.ADMIN)) return@delete
        val pid = safeParseUUID(call.parameters["id"])
            ?: return@delete call.respond(HttpStatusCode.BadRequest,
                ApiError.badRequest("Invalid or missing project ID"))
        val segmentId = safeParseUUID(call.parameters["segmentId"])
            ?: return@delete call.respond(HttpStatusCode.BadRequest,
                ApiError.badRequest("Invalid or missing segment ID"))

        transaction {
            Segments.deleteWhere {
                (Segments.id eq segmentId) and (Segments.projectId eq pid)
            }
        }
        call.respond(HttpStatusCode.NoContent)
    }

    get("/projects/{id}/segments/{segmentId}/analysis") {
        val pid = safeParseUUID(call.parameters["id"])
            ?: return@get call.respond(HttpStatusCode.BadRequest,
                ApiError.badRequest("Invalid or missing project ID"))
        val segmentId = safeParseUUID(call.parameters["segmentId"])
            ?: return@get call.respond(HttpStatusCode.BadRequest,
                ApiError.badRequest("Invalid or missing segment ID"))
        val filter = call.request.queryParameters["filter"] ?: "7d"

        val segment = transaction {
            Segments.selectAll().where {
                (Segments.id eq segmentId) and (Segments.projectId eq pid)
            }.singleOrNull()
        } ?: return@get call.respond(HttpStatusCode.NotFound,
            ApiError.notFound("Segment not found"))

        val filters = try {
            Json.decodeFromString<List<SegmentFilter>>(segment[Segments.filtersJson])
        } catch (_: SerializationException) { emptyList() }

        val (start, end) = getCurrentPeriod(filter)

        val analysis = analyzeSegment(segmentId, segment[Segments.name], pid, filters, start, end)
        call.respond(analysis)
    }

}

private const val MAX_SEGMENT_NAME_LENGTH = 100
private const val MAX_SEGMENT_DESCRIPTION_LENGTH = 255
private val SEGMENT_FIELDS = setOf("browser", "os", "device", "country", "city", "path", "referrer", "eventType")
private val SEGMENT_OPERATORS = setOf("equals", "not_equals", "contains", "starts_with")

/** Read a segment from the request body; answers 400 and returns null when it is not valid. */
private suspend fun ApplicationCall.receiveValidSegment(): SegmentRequest? {
    val request = try {
        receive<SegmentRequest>()
    } catch (_: io.ktor.server.plugins.ContentTransformationException) {
        respond(HttpStatusCode.BadRequest, ApiError.badRequest("Invalid request body"))
        return null
    }
    val badFilter = request.filters.firstOrNull { it.field !in SEGMENT_FIELDS || it.operator !in SEGMENT_OPERATORS }
    val problem = when {
        request.name.isBlank() -> "Segment name is required"
        request.name.trim().length > MAX_SEGMENT_NAME_LENGTH ->
            "Segment name must be at most $MAX_SEGMENT_NAME_LENGTH characters"
        (request.description?.trim()?.length ?: 0) > MAX_SEGMENT_DESCRIPTION_LENGTH ->
            "Description must be at most $MAX_SEGMENT_DESCRIPTION_LENGTH characters"
        request.filters.isEmpty() -> "At least one filter is required"
        badFilter != null && badFilter.field !in SEGMENT_FIELDS ->
            "Invalid filter field: ${badFilter.field}. Valid: $SEGMENT_FIELDS"
        badFilter != null -> "Invalid operator: ${badFilter.operator}. Valid: $SEGMENT_OPERATORS"
        else -> null
    }
    if (problem != null) {
        respond(HttpStatusCode.BadRequest, ApiError.badRequest(problem))
        return null
    }
    return request
}

/** Email reports and SMTP status. */
private fun Route.emailReportRoutes() {
    // ── Email Reports ────────────────────────────────────────────

    get("/projects/{id}/email-reports") {
        val pid = safeParseUUID(call.parameters["id"])
            ?: return@get call.respond(HttpStatusCode.BadRequest,
                ApiError.badRequest("Invalid or missing project ID"))

        val reports = transaction {
            EmailReports.selectAll().where {
                EmailReports.projectId eq pid
            }.map {
                EmailReportResponse(
                    id = it[EmailReports.id].toString(),
                    projectId = it[EmailReports.projectId].toString(),
                    recipientEmail = it[EmailReports.recipientEmail],
                    schedule = it[EmailReports.schedule],
                    sendHour = it[EmailReports.sendHour],
                    sendDay = it[EmailReports.sendDay],
                    timezone = it[EmailReports.timezone],
                    subjectTemplate = it[EmailReports.subjectTemplate],
                    headerText = it[EmailReports.headerText],
                    footerText = it[EmailReports.footerText],
                    includeSections = it[EmailReports.includeSections].split(",").map { s -> s.trim() },
                    isActive = it[EmailReports.isActive],
                    lastSentAt = it[EmailReports.lastSentAt]?.toApiString(),
                    createdAt = it[EmailReports.createdAt].toApiString()
                )
            }
        }
        call.respond(reports)
    }

    post("/projects/{id}/email-reports") {
        if (!call.requireRole(UserRole.ADMIN)) return@post
        val pid = safeParseUUID(call.parameters["id"])
            ?: return@post call.respond(HttpStatusCode.BadRequest,
                ApiError.badRequest("Invalid or missing project ID"))

        val request = try {
            call.receive<CreateEmailReportRequest>()
        } catch (_: io.ktor.server.plugins.ContentTransformationException) {
            return@post call.respond(HttpStatusCode.BadRequest,
                ApiError.badRequest("Invalid request body"))
        }

        if (!isOneEmailAddress(request.recipientEmail)) {
            return@post call.respond(HttpStatusCode.BadRequest,
                ApiError.badRequest("Invalid email address"))
        }

        if (request.schedule.uppercase() !in REPORT_SCHEDULES) {
            return@post call.respond(HttpStatusCode.BadRequest,
                ApiError.badRequest("Schedule must be one of: $REPORT_SCHEDULES"))
        }
        if (!isValidZone(request.timezone)) {
            return@post call.respond(HttpStatusCode.BadRequest,
                ApiError.badRequest("Unknown timezone: ${request.timezone}"))
        }

        val reportId = UUID.randomUUID()
        transaction {
            EmailReports.insert {
                it[EmailReports.id] = reportId
                it[EmailReports.projectId] = pid
                it[EmailReports.recipientEmail] = request.recipientEmail.take(320)
                it[EmailReports.schedule] = request.schedule.uppercase()
                it[EmailReports.sendHour] = request.sendHour.coerceIn(0, 23)
                it[EmailReports.sendDay] = request.sendDay.coerceIn(1, 28)
                it[EmailReports.timezone] = request.timezone.take(50)
                it[EmailReports.subjectTemplate] = request.subjectTemplate.take(500)
                it[EmailReports.headerText] = request.headerText?.take(500)
                it[EmailReports.footerText] = request.footerText?.take(500)
                it[EmailReports.includeSections] = request.includeSections.joinToString(",")
            }
        }

        call.respond(HttpStatusCode.Created, buildJsonObject {
            put("id", reportId.toString())
            put("success", true)
        })
    }

    put("/projects/{id}/email-reports/{reportId}") {
        if (!call.requireRole(UserRole.ADMIN)) return@put
        val pid = safeParseUUID(call.parameters["id"])
            ?: return@put call.respond(HttpStatusCode.BadRequest,
                ApiError.badRequest("Invalid or missing project ID"))
        val reportId = safeParseUUID(call.parameters["reportId"])
            ?: return@put call.respond(HttpStatusCode.BadRequest,
                ApiError.badRequest("Invalid or missing report ID"))

        val request = try {
            call.receive<UpdateEmailReportRequest>()
        } catch (_: io.ktor.server.plugins.ContentTransformationException) {
            return@put call.respond(HttpStatusCode.BadRequest,
                ApiError.badRequest("Invalid request body"))
        }

        if (request.timezone != null && !isValidZone(request.timezone)) {
            return@put call.respond(HttpStatusCode.BadRequest,
                ApiError.badRequest("Unknown timezone: ${request.timezone}"))
        }
        if (request.schedule != null && request.schedule.uppercase() !in REPORT_SCHEDULES) {
            return@put call.respond(HttpStatusCode.BadRequest,
                ApiError.badRequest("Schedule must be one of: $REPORT_SCHEDULES"))
        }

        val updated = transaction {
            val current = EmailReports.selectAll().where {
                (EmailReports.id eq reportId) and
                        (EmailReports.projectId eq pid)
            }.singleOrNull()
            val exists = current != null

            if (current != null) {
                // A new schedule, or a report switched back on, starts counting from now: the slot that already
                // passed under the new schedule is not owed, so saving does not send a catch-up report at once
                val rescheduled = request.schedule?.let { it.uppercase() != current[EmailReports.schedule] } == true ||
                    request.sendHour?.let { it.coerceIn(0, 23) != current[EmailReports.sendHour] } == true ||
                    request.sendDay?.let { it.coerceIn(1, 28) != current[EmailReports.sendDay] } == true ||
                    request.timezone?.let { it != current[EmailReports.timezone] } == true ||
                    (request.isActive == true && !current[EmailReports.isActive])
                EmailReports.update({
                    (EmailReports.id eq reportId) and
                            (EmailReports.projectId eq pid)
                }) {
                    if (rescheduled) it[EmailReports.createdAt] = LocalDateTime.now()
                    request.isActive?.let { v -> it[EmailReports.isActive] = v }
                    request.schedule?.let { v -> it[EmailReports.schedule] = v.uppercase() }
                    request.sendHour?.let { v -> it[EmailReports.sendHour] = v.coerceIn(0, 23) }
                    request.sendDay?.let { v -> it[EmailReports.sendDay] = v.coerceIn(1, 28) }
                    request.timezone?.let { v -> it[EmailReports.timezone] = v }
                    request.subjectTemplate?.let { v -> it[EmailReports.subjectTemplate] = v.take(500) }
                    request.headerText?.let { v -> it[EmailReports.headerText] = v.take(500) }
                    request.footerText?.let { v -> it[EmailReports.footerText] = v.take(500) }
                    request.includeSections?.let { v -> it[EmailReports.includeSections] = v.joinToString(",") }
                }
            }
            exists
        }

        if (updated) {
            call.respond(HttpStatusCode.OK, buildJsonObject { put("success", true) })
        } else {
            call.respond(HttpStatusCode.NotFound, ApiError.notFound("Email report not found"))
        }
    }

    delete("/projects/{id}/email-reports/{reportId}") {
        if (!call.requireRole(UserRole.ADMIN)) return@delete
        val pid = safeParseUUID(call.parameters["id"])
            ?: return@delete call.respond(HttpStatusCode.BadRequest,
                ApiError.badRequest("Invalid or missing project ID"))
        val reportId = safeParseUUID(call.parameters["reportId"])
            ?: return@delete call.respond(HttpStatusCode.BadRequest,
                ApiError.badRequest("Invalid or missing report ID"))

        val deleted = transaction {
            EmailReports.deleteWhere {
                (EmailReports.id eq reportId) and
                        (EmailReports.projectId eq pid)
            } > 0
        }

        if (deleted) {
            call.respond(HttpStatusCode.NoContent)
        } else {
            call.respond(HttpStatusCode.NotFound, ApiError.notFound("Email report not found"))
        }
    }

    post("/projects/{id}/email-reports/{reportId}/test") {
        if (!call.requireRole(UserRole.ADMIN)) return@post
        val pid = safeParseUUID(call.parameters["id"])
            ?: return@post call.respond(HttpStatusCode.BadRequest,
                ApiError.badRequest("Invalid or missing project ID"))
        val reportId = safeParseUUID(call.parameters["reportId"])
            ?: return@post call.respond(HttpStatusCode.BadRequest,
                ApiError.badRequest("Invalid or missing report ID"))

        val report = transaction {
            EmailReports.selectAll().where {
                (EmailReports.id eq reportId) and
                        (EmailReports.projectId eq pid)
            }.singleOrNull()
        } ?: return@post call.respond(HttpStatusCode.NotFound,
            ApiError.notFound("Email report not found"))

        if (!EmailService.isConfigured()) {
            return@post call.respond(HttpStatusCode.BadRequest,
                ApiError.badRequest("SMTP is not configured. Set SMTP_HOST and SMTP_FROM environment variables."))
        }

        EmailService.sendReportAsync(
            projectId = pid,
            recipientEmail = report[EmailReports.recipientEmail],
            period = when (report[EmailReports.schedule]) {
                "DAILY" -> "24h"
                "WEEKLY" -> "7d"
                "MONTHLY" -> "30d"
                else -> "7d"
            },
            reportId = reportId,
            recordSend = false // a test must not replace today's scheduled send
        )

        call.respond(HttpStatusCode.OK, buildJsonObject {
            put("success", true)
            put("message", "Test email report queued for delivery")
        })
    }

    get("/smtp/status") {
        val status = EmailService.getSmtpStatus()
        call.respond(
            SmtpStatusResponse(
                configured = status["configured"] as Boolean,
                host = status["host"] as? String,
                port = status["port"] as? Int,
                from = status["from"] as? String
            )
        )
    }

}

private fun Route.revenueRoutes() {
    // ── Revenue Analytics ─────────────────────────────────────────

    get("/projects/{id}/revenue") {
        val pid = safeParseUUID(call.parameters["id"])
            ?: return@get call.respond(HttpStatusCode.BadRequest,
                ApiError.badRequest("Invalid or missing project ID"))

        val filter = call.request.queryParameters["filter"] ?: "7d"
        val (start, end) = getCurrentPeriod(filter)
        val stats = QueryCache.getOrCompute("$pid:revenue:$filter") {
            RevenueAnalysisUtils.calculateRevenue(pid, start, end)
        }
        call.respond(stats)
    }

    get("/projects/{id}/revenue/breakdown") {
        val pid = safeParseUUID(call.parameters["id"])
            ?: return@get call.respond(HttpStatusCode.BadRequest,
                ApiError.badRequest("Invalid or missing project ID"))

        val filter = call.request.queryParameters["filter"] ?: "7d"
        val (start, end) = getCurrentPeriod(filter)
        val breakdown = QueryCache.getOrCompute("$pid:revenue-breakdown:$filter") {
            RevenueAnalysisUtils.calculateRevenueByEvent(pid, start, end)
        }
        call.respond(breakdown)
    }

    get("/projects/{id}/revenue/attribution") {
        val pid = safeParseUUID(call.parameters["id"])
            ?: return@get call.respond(HttpStatusCode.BadRequest,
                ApiError.badRequest("Invalid or missing project ID"))

        val filter = call.request.queryParameters["filter"] ?: "7d"
        val (start, end) = getCurrentPeriod(filter)
        val attribution = QueryCache.getOrCompute("$pid:revenue-attribution:$filter") {
            RevenueAnalysisUtils.calculateRevenueAttribution(pid, start, end)
        }
        call.respond(attribution)
    }
}

private val REPORT_SCHEDULES = listOf("DAILY", "WEEKLY", "MONTHLY")
private const val MAX_EMAIL_LENGTH = 320

/** Exactly one plain address (no list, no display name) that the mail library accepts and the column holds. */
private fun isOneEmailAddress(text: String): Boolean = text.length <= MAX_EMAIL_LENGTH && runCatching {
    jakarta.mail.internet.InternetAddress(text, true).address == text && text.substringAfter('@').isNotEmpty()
}.getOrDefault(false)

/** A timezone id java.time understands, short enough for the column. */
private fun isValidZone(id: String): Boolean = id.length <= 50 && runCatching { java.time.ZoneId.of(id) }.isSuccess

private const val ANNOTATION_TEXT_MAX = 200

/** Notes on the views chart: everyone who can see the project reads them, admins add and delete them. */
private fun Route.annotationRoutes() {
    get("/projects/{id}/annotations") {
        val pid = safeParseUUID(call.parameters["id"])
            ?: return@get call.respond(HttpStatusCode.BadRequest, ApiError.badRequest("Invalid or missing project ID"))
        val notes = transaction {
            Annotations.selectAll().where { Annotations.projectId eq pid }
                .orderBy(Annotations.date to SortOrder.ASC, Annotations.createdAt to SortOrder.ASC)
                .map { AnnotationResponse(it[Annotations.id].toString(), it[Annotations.date].toString(), it[Annotations.text]) }
        }
        call.respond(notes)
    }

    post("/projects/{id}/annotations") {
        if (!call.requireRole(UserRole.ADMIN)) return@post
        val pid = safeParseUUID(call.parameters["id"])
            ?: return@post call.respond(HttpStatusCode.BadRequest, ApiError.badRequest("Invalid or missing project ID"))
        val request = try {
            call.receive<AnnotationRequest>()
        } catch (_: io.ktor.server.plugins.ContentTransformationException) {
            return@post call.respond(HttpStatusCode.BadRequest, ApiError.badRequest("Invalid request body"))
        }
        val date = try {
            java.time.LocalDate.parse(request.date)
        } catch (_: java.time.format.DateTimeParseException) {
            return@post call.respond(HttpStatusCode.BadRequest, ApiError.badRequest("The date must look like 2026-12-20"))
        }
        val text = request.text.trim()
        if (text.isEmpty() || text.length > ANNOTATION_TEXT_MAX) {
            return@post call.respond(HttpStatusCode.BadRequest,
                ApiError.badRequest("A note needs some text, at most $ANNOTATION_TEXT_MAX characters"))
        }
        val exists = transaction { Projects.selectAll().where { Projects.id eq pid }.count() > 0 }
        if (!exists) return@post call.respond(HttpStatusCode.NotFound, ApiError.notFound("Project not found"))

        val noteId = UUID.randomUUID()
        transaction {
            Annotations.insert {
                it[id] = noteId
                it[projectId] = pid
                it[Annotations.date] = date
                it[Annotations.text] = text
            }
        }
        call.respond(HttpStatusCode.Created, AnnotationResponse(noteId.toString(), date.toString(), text))
    }

    delete("/projects/{id}/annotations/{annotationId}") {
        if (!call.requireRole(UserRole.ADMIN)) return@delete
        val pid = safeParseUUID(call.parameters["id"])
            ?: return@delete call.respond(HttpStatusCode.BadRequest, ApiError.badRequest("Invalid or missing project ID"))
        val noteId = safeParseUUID(call.parameters["annotationId"])
            ?: return@delete call.respond(HttpStatusCode.BadRequest, ApiError.badRequest("Invalid or missing note ID"))
        val deleted = transaction {
            Annotations.deleteWhere { (Annotations.id eq noteId) and (Annotations.projectId eq pid) }
        }
        if (deleted > 0) call.respond(HttpStatusCode.NoContent)
        else call.respond(HttpStatusCode.NotFound, ApiError.notFound("Note not found"))
    }
}
