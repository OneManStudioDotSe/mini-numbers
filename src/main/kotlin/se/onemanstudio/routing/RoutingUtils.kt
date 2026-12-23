package se.onemanstudio.routing

import org.jetbrains.exposed.v1.core.*
import org.jetbrains.exposed.v1.jdbc.*
import org.jetbrains.exposed.v1.jdbc.transactions.transaction
import se.onemanstudio.api.models.dashboard.*
import se.onemanstudio.core.AnalyticsSecurity
import se.onemanstudio.db.*
import java.time.LocalDateTime
import java.util.UUID
import kotlin.math.roundToInt

fun safeParseUUID(value: String?): UUID? {
    if (value == null) return null
    return try {
        UUID.fromString(value)
    } catch (_: IllegalArgumentException) {
        null
    }
}

/**
 * Compute aggregated globe visualization data.
 * Groups visitors by rounded lat/lon (1 decimal place, ~11km) for clustering.
 * [only] narrows it like the report's Filter by, so the globe of a period shows the visits its bars count.
 */
fun computeGlobeData(projectId: UUID, cutoff: LocalDateTime, only: Op<Boolean>? = null): GlobeData {
    return transaction {
        // Page views only, like the report: a heartbeat every 30 seconds is not a visit
        val inScope = (Events.projectId eq projectId) and
                (Events.timestamp greaterEq cutoff) and
                (Events.eventType eq "pageview") and
                (Events.latitude.isNotNull()) and
                (Events.longitude.isNotNull())
        val scoped = if (only == null) inScope else inScope and only

        // Counted by the database per stored place, so a long period does not load every event into memory
        val views = Events.id.count()
        val lastSeen = Events.timestamp.max()
        val places = Events.select(Events.latitude, Events.longitude, Events.city, Events.country, views, lastSeen)
            .where { scoped }
            .groupBy(Events.latitude, Events.longitude, Events.city, Events.country)
            .toList()

        // Round coordinates to 1 decimal place for clustering
        data class GeoKey(val lat: Double, val lng: Double)

        val grouped = places.groupBy { row ->
            GeoKey(
                (row[Events.latitude]!! * 10.0).roundToInt() / 10.0,
                (row[Events.longitude]!! * 10.0).roundToInt() / 10.0
            )
        }

        val visitors = grouped.map { (key, rows) ->
            val mostRecent = rows.maxByOrNull { it[lastSeen] ?: LocalDateTime.MIN }
            GlobeVisitor(
                lat = key.lat,
                lng = key.lng,
                city = mostRecent?.get(Events.city),
                country = mostRecent?.get(Events.country),
                count = rows.sumOf { it[views] },
                lastSeen = (mostRecent?.get(lastSeen) ?: LocalDateTime.now()).toString()
            )
        }.sortedByDescending { it.count }

        val distinctVisitors = Events.visitorHash.countDistinct()
        val totalActive = Events.select(distinctVisitors).where { scoped }.single()[distinctVisitors]

        GlobeData(visitors = visitors, totalActive = totalActive)
    }
}

/**
 * A demo session's browser, OS and device. An app's "browser" is its version with the platform, as UserAgentParser
 * reads it from an app ("CornerShop 2.4 · iOS"), on a phone or a tablet.
 */
private fun demoTechnology(app: Boolean, random: java.util.Random): Triple<String, String, String> {
    if (!app) {
        return Triple(
            listOf("Chrome", "Firefox", "Safari", "Edge", "Opera").random(),
            listOf("Windows", "macOS", "Linux", "iOS", "Android").random(),
            listOf("Desktop", "Mobile", "Tablet").random()
        )
    }
    val platform = if (random.nextBoolean()) "iOS" else "Android"
    val version = listOf("2.2", "2.3", "2.3", "2.4", "2.4", "2.4").random()
    val device = if (random.nextDouble() < 0.85) "Mobile" else "Tablet"
    return Triple("CornerShop $version · $platform", platform, device)
}

/**
 * Generate realistic demo/dummy data for testing. An app gets screens, app versions and no referrers, campaign tags,
 * scroll depth or downloads, since an app never sends them.
 */
fun generateDemoData(projectId: UUID, count: Int, timeScope: Int = 30, app: Boolean = false): Int {
    if (count == 0) return 0
    val effectiveTimeScope = maxOf(1, timeScope)

    val paths = if (app) {
        listOf("/home", "/shop", "/shop/mug", "/shop/tote", "/cart", "/checkout", "/search", "/events", "/settings", "/onboarding")
    } else {
        listOf(
            "/", "/about", "/contact", "/blog", "/products", "/services",
            "/blog/getting-started", "/blog/tutorial", "/blog/announcement",
            "/products/item-1", "/products/item-2", "/products/item-3",
            "/pricing", "/faq", "/docs", "/docs/api", "/docs/guide"
        )
    }

    val referrers = listOf(
        null, "https://google.com/search", "https://twitter.com",
        "https://facebook.com", "https://github.com", "https://reddit.com",
        "https://linkedin.com", "https://news.ycombinator.com",
        "https://chatgpt.com/", "https://www.perplexity.ai/", "https://claude.ai/"
    )

    val customEventNames = if (app) {
        listOf("signup", "add_to_cart", "purchase", "share", "search", "push_opened")
    } else {
        listOf(
            "signup", "download", "purchase", "newsletter_subscribe", "share",
            "contact_form", "add_to_cart", "video_play", "search", "scroll_depth"
        )
    }

    // ISO codes, as the GeoIP lookup stores them for real visits
    val countries = listOf("US", "GB", "CA", "DE", "FR", "ES", "IT", "AU", "JP", "BR")
    val usCities = listOf("New York", "Los Angeles", "Chicago", "Houston", "Phoenix")
    val ukCities = listOf("London", "Manchester", "Birmingham", "Leeds", "Glasgow")
    val caCities = listOf("Toronto", "Montreal", "Vancouver", "Calgary", "Ottawa")
    val deCities = listOf("Berlin", "Munich", "Hamburg", "Frankfurt", "Cologne")
    val frCities = listOf("Paris", "Marseille", "Lyon", "Toulouse", "Nice")
    val esCities = listOf("Madrid", "Barcelona", "Valencia", "Seville", "Zaragoza")
    val itCities = listOf("Rome", "Milan", "Naples", "Turin", "Florence")
    val auCities = listOf("Sydney", "Melbourne", "Brisbane", "Perth", "Adelaide")
    val jpCities = listOf("Tokyo", "Osaka", "Yokohama", "Nagoya", "Sapporo")
    val brCities = listOf("São Paulo", "Rio de Janeiro", "Brasília", "Salvador", "Fortaleza")

    val cities = mapOf(
        "US" to usCities,
        "GB" to ukCities,
        "CA" to caCities,
        "DE" to deCities,
        "FR" to frCities,
        "ES" to esCities,
        "IT" to itCities,
        "AU" to auCities,
        "JP" to jpCities,
        "BR" to brCities
    )

    val usRegions = listOf("California", "New York", "Texas", "Florida", "Illinois")
    val ukRegions = listOf("England", "Scotland", "Wales")
    val caRegions = listOf("Ontario", "Quebec", "British Columbia", "Alberta")
    val deRegions = listOf("Bavaria", "North Rhine-Westphalia", "Berlin", "Hamburg")
    val frRegions = listOf("Île-de-France", "Provence-Alpes-Côte d'Azur", "Auvergne-Rhône-Alpes")
    val esRegions = listOf("Catalonia", "Madrid", "Andalusia", "Valencia")
    val itRegions = listOf("Lombardy", "Lazio", "Campania", "Tuscany")
    val auRegions = listOf("New South Wales", "Victoria", "Queensland", "Western Australia")
    val jpRegions = listOf("Tokyo", "Osaka", "Kanagawa", "Aichi")
    val brRegions = listOf("São Paulo", "Rio de Janeiro", "Minas Gerais", "Bahia")

    val regions = mapOf(
        "US" to usRegions,
        "GB" to ukRegions,
        "CA" to caRegions,
        "DE" to deRegions,
        "FR" to frRegions,
        "ES" to esRegions,
        "IT" to itRegions,
        "AU" to auRegions,
        "JP" to jpRegions,
        "BR" to brRegions
    )
    val usCityCoords = mapOf(
        "New York" to (40.7128 to -74.0060),
        "Los Angeles" to (34.0522 to -118.2437),
        "Chicago" to (41.8781 to -87.6298),
        "Houston" to (29.7604 to -95.3698),
        "Phoenix" to (33.4484 to -112.0740)
    )
    val euCityCoords = mapOf(
        "London" to (51.5074 to -0.1278),
        "Manchester" to (53.4808 to -2.2426),
        "Birmingham" to (52.4862 to -1.8904),
        "Leeds" to (53.8008 to -1.5491),
        "Glasgow" to (55.8642 to -4.2518),
        "Berlin" to (52.5200 to 13.4050),
        "Munich" to (48.1351 to 11.5820),
        "Hamburg" to (53.5511 to 9.9937),
        "Frankfurt" to (50.1109 to 8.6821),
        "Cologne" to (50.9375 to 6.9603),
        "Paris" to (48.8566 to 2.3522),
        "Marseille" to (43.2965 to 5.3698),
        "Lyon" to (45.7640 to 4.8357),
        "Toulouse" to (43.6047 to 1.4442),
        "Nice" to (43.7102 to 7.2620),
        "Madrid" to (40.4168 to -3.7038),
        "Barcelona" to (41.3874 to 2.1686),
        "Valencia" to (39.4699 to -0.3763),
        "Seville" to (37.3891 to -5.9845),
        "Zaragoza" to (41.6488 to -0.8891),
        "Rome" to (41.9028 to 12.4964),
        "Milan" to (45.4642 to 9.1900),
        "Naples" to (40.8518 to 14.2681),
        "Turin" to (45.0703 to 7.6869),
        "Florence" to (43.7696 to 11.2558)
    )
    val otherCityCoords = mapOf(
        "Toronto" to (43.6532 to -79.3832),
        "Montreal" to (45.5017 to -73.5673),
        "Vancouver" to (49.2827 to -123.1207),
        "Calgary" to (51.0447 to -114.0719),
        "Ottawa" to (45.4215 to -75.6972),
        "Sydney" to (-33.8688 to 151.2093),
        "Melbourne" to (-37.8136 to 144.9631),
        "Brisbane" to (-27.4698 to 153.0251),
        "Perth" to (-31.9505 to 115.8605),
        "Adelaide" to (-34.9285 to 138.6007),
        "Tokyo" to (35.6762 to 139.6503),
        "Osaka" to (34.6937 to 135.5023),
        "Yokohama" to (35.4437 to 139.6380),
        "Nagoya" to (35.1815 to 136.9066),
        "Sapporo" to (43.0618 to 141.3545),
        "São Paulo" to (-23.5505 to -46.6333),
        "Rio de Janeiro" to (-22.9068 to -43.1729),
        "Brasília" to (-15.8267 to -47.9218),
        "Salvador" to (-12.9714 to -38.5124),
        "Fortaleza" to (-3.7172 to -38.5433)
    )
    val cityCoordinates = usCityCoords + euCityCoords + otherCityCoords
    val utmSources = listOf(null, null, null, "google", "facebook", "twitter", "newsletter", "linkedin")
    val utmMediums = listOf(null, null, null, "cpc", "social", "email", "organic", "referral")
    val utmCampaigns = listOf(null, null, null, "spring_sale", "product_launch", "brand_awareness", "retargeting")
    val outboundUrls = listOf(
        "https://github.com/example", "https://docs.example.com", "https://twitter.com/share",
        "https://linkedin.com/post", "https://medium.com/article"
    )
    val downloadUrls = listOf(
        "https://example.com/files/report.pdf", "https://example.com/files/data.csv",
        "https://example.com/files/sdk.zip", "https://example.com/files/guide.docx"
    )

    // The steps of the funnel seedDemoGoalsFunnelsSegments adds, so that it shows sessions past its first step
    val funnelWalk = listOf(
        "pageview" to if (app) "/shop" else "/products",
        "pageview" to if (app) "/shop/mug" else "/products/item-1",
        "custom" to "add_to_cart",
        "custom" to "purchase",
    )

    val random = java.util.Random()
    val now = LocalDateTime.now()

    var inserted = 0
    var remaining = count

    transaction {
        while (remaining > 0) {
            val daysAgo = random.nextInt(effectiveTimeScope)
            val sessionStart = now.minusDays(daysAgo.toLong())
                .minusHours(random.nextInt(24).toLong())
                .minusMinutes(random.nextInt(60).toLong())

            val country = countries.random()
            val city = cities[country]?.random()
            val sessionId = UUID.randomUUID().toString()
            val (browser, os, device) = demoTechnology(app, random)
            val referrer = if (app) null else referrers.random()

            val visitorHash = AnalyticsSecurity.generateVisitorHash(
                ip = "192.168.${random.nextInt(255)}.${random.nextInt(255)}",
                userAgent = browser,
                projectId = projectId.toString()
            )

            val isBounce = random.nextDouble() < 0.4
            // A quarter of the other sessions walk the funnel, dropping off along the way
            val walk = if (!isBounce && random.nextDouble() < 0.25) funnelWalk.take(1 + random.nextInt(4)) else emptyList()
            val sessionEvents = if (isBounce) 1 else minOf(maxOf(2 + random.nextInt(4), walk.size), remaining)

            var currentTimestamp = sessionStart
            val firstPath = walk.firstOrNull()?.second ?: paths.random()

            for (eventIdx in 0 until sessionEvents) {
                if (remaining <= 0) break

                val isFirstEvent = eventIdx == 0
                val eventType: String
                val path: String
                val customEventName: String?

                if (isFirstEvent) {
                    eventType = "pageview"
                    path = firstPath
                    customEventName = null
                } else if (eventIdx < walk.size) {
                    val (type, value) = walk[eventIdx]
                    eventType = type
                    path = if (type == "pageview") value else walk[1].second
                    customEventName = value.takeIf { type == "custom" }
                } else if (!isBounce && random.nextDouble() < 0.25) {
                    eventType = "custom"
                    path = firstPath
                    customEventName = customEventNames.random()
                } else if (!isBounce && random.nextDouble() < 0.4) {
                    eventType = "pageview"
                    path = paths.filter { it != firstPath }.random()
                    customEventName = null
                } else {
                    eventType = "heartbeat"
                    path = firstPath
                    customEventName = null
                }

                val coords = city?.let { cityCoordinates[it] }
                Events.insert {
                    it[Events.projectId] = projectId
                    it[Events.visitorHash] = visitorHash
                    it[Events.sessionId] = sessionId
                    it[Events.eventType] = eventType
                    it[Events.eventName] = customEventName
                    it[Events.path] = path
                    it[Events.referrer] = if (isFirstEvent) referrer else null
                    it[Events.country] = country
                    it[Events.city] = city
                    it[Events.browser] = browser
                    it[Events.os] = os
                    it[Events.device] = device
                    it[Events.duration] = if (eventType == "heartbeat") 30 else 0
                    it[Events.timestamp] = currentTimestamp
                    it[Events.region] = regions[country]?.random()
                    it[Events.latitude] = coords?.first
                    it[Events.longitude] = coords?.second
                    if (eventType == "pageview" && isFirstEvent && !app) {
                        it[Events.utmSource] = utmSources.random()
                        it[Events.utmMedium] = utmMediums.random()
                        it[Events.utmCampaign] = utmCampaigns.random()
                    }
                    if (eventType == "custom") {
                        val evName = customEventName ?: ""
                        when {
                            evName == "purchase" -> {
                                val rev = listOf(9.99, 19.99, 29.99, 49.99, 99.99, 149.99).random()
                                val prod = listOf("Starter", "Pro", "Enterprise", "Add-on").random()
                                it[Events.properties] = """{"revenue":$rev,"currency":"USD","product":"$prod"}"""
                            }
                            evName == "add_to_cart" && random.nextDouble() < 0.3 -> {
                                val rev = listOf(9.99, 19.99, 29.99, 49.99).random()
                                val item = listOf("Widget", "Plugin", "Theme").random()
                                it[Events.properties] = """{"revenue":$rev,"currency":"USD","item":"$item"}"""
                            }
                            random.nextDouble() < 0.3 -> {
                                val plan = listOf("free", "pro", "enterprise").random()
                                val value = random.nextInt(100)
                                it[Events.properties] = """{"plan":"$plan","value":"$value"}"""
                            }
                        }
                    }
                }

                if (!app && eventType == "pageview" && random.nextDouble() < 0.6) {
                    val scrollDepths = listOf(25, 50, 75, 100)
                    val maxScroll = scrollDepths[random.nextInt(scrollDepths.size)]
                    for (depth in scrollDepths) {
                        if (depth > maxScroll || remaining <= 0) break
                        Events.insert {
                            it[Events.projectId] = projectId
                            it[Events.visitorHash] = visitorHash
                            it[Events.sessionId] = sessionId
                            it[Events.eventType] = "scroll"
                            it[Events.path] = path
                            it[Events.country] = country
                            it[Events.city] = city
                            it[Events.browser] = browser
                            it[Events.os] = os
                            it[Events.device] = device
                            it[Events.scrollDepth] = depth
                            it[Events.region] = regions[country]?.random()
                            it[Events.latitude] = coords?.first
                            it[Events.longitude] = coords?.second
                            it[Events.timestamp] = currentTimestamp.plusSeconds(depth.toLong())
                        }
                        inserted++
                        remaining--
                    }
                }

                if (!isFirstEvent && random.nextDouble() < 0.1 && remaining > 0) {
                    val isDownload = !app && random.nextBoolean()
                    Events.insert {
                        it[Events.projectId] = projectId
                        it[Events.visitorHash] = visitorHash
                        it[Events.sessionId] = sessionId
                        it[Events.eventType] = if (isDownload) "download" else "outbound"
                        it[Events.eventName] = when {
                            isDownload -> "report.pdf"
                            app -> "instagram.com"
                            else -> "github.com"
                        }
                        it[Events.path] = path
                        it[Events.country] = country
                        it[Events.city] = city
                        it[Events.browser] = browser
                        it[Events.os] = os
                        it[Events.device] = device
                        it[Events.targetUrl] = when {
                            isDownload -> downloadUrls.random()
                            app -> "https://instagram.com/cornershop"
                            else -> outboundUrls.random()
                        }
                        it[Events.region] = regions[country]?.random()
                        it[Events.latitude] = coords?.first
                        it[Events.longitude] = coords?.second
                        it[Events.timestamp] = currentTimestamp.plusSeconds(5)
                    }
                    inserted++
                    remaining--
                }

                currentTimestamp = currentTimestamp.plusSeconds(30)
                inserted++
                remaining--
            }
        }
    }
    return inserted
}

/**
 * Seed demo conversion goals, funnels, and segments for a project; an app's speak of screens, platforms and versions.
 */
fun seedDemoGoalsFunnelsSegments(projectId: UUID, app: Boolean = false) = transaction {
    val hasGoals = ConversionGoals.selectAll().where { ConversionGoals.projectId eq projectId }.count() > 0
    val hasFunnels = Funnels.selectAll().where { Funnels.projectId eq projectId }.count() > 0
    val hasSegments = Segments.selectAll().where { Segments.projectId eq projectId }.count() > 0

    if (!hasGoals) {
        val goals = if (app) {
            listOf(
                Triple("Signups", "event", "signup"),
                Triple("Purchases", "event", "purchase"),
                Triple("Shares", "event", "share"),
                Triple("Reached checkout", "url", "/checkout"),
            )
        } else listOf(
            Triple("Signups", "event", "signup"),
            Triple("Purchases", "event", "purchase"),
            Triple("Newsletter subscribers", "event", "newsletter_subscribe"),
            Triple("Pricing page visits", "url", "/pricing"),
            Triple("Blog readers", "url", "/blog"),
        )
        for ((name, type, matchValue) in goals) {
            ConversionGoals.insert {
                it[id] = UUID.randomUUID()
                it[ConversionGoals.projectId] = projectId
                it[ConversionGoals.name] = name
                it[goalType] = type
                it[ConversionGoals.matchValue] = matchValue
            }
        }
    }

    if (!hasFunnels) {
        val purchaseFunnelId = UUID.randomUUID()
        Funnels.insert {
            it[id] = purchaseFunnelId
            it[Funnels.projectId] = projectId
            it[name] = if (app) "Shop to purchase" else "Product purchase"
        }
        val purchaseSteps = listOf(
            Triple(1, if (app) "Open the shop" else "View products", (if (app) "/shop" else "/products") to "url"),
            Triple(2, "View product detail", (if (app) "/shop/mug" else "/products/item-1") to "url"),
            Triple(3, "Add to cart", "add_to_cart" to "event"),
            Triple(4, "Complete purchase", "purchase" to "event"),
        )
        for ((order, stepName, matchPair) in purchaseSteps) {
            FunnelSteps.insert {
                it[id] = UUID.randomUUID()
                it[funnelId] = purchaseFunnelId
                it[stepNumber] = order
                it[name] = stepName
                it[stepType] = matchPair.second
                it[matchValue] = matchPair.first
            }
        }
    }

    if (!hasSegments) {
        val segments = if (app) {
            listOf(
                Triple("iOS", "People on iPhone and iPad", """[{"field":"os","operator":"equals","value":"iOS","logic":"AND"}]"""),
                Triple("Android", "People on Android", """[{"field":"os","operator":"equals","value":"Android","logic":"AND"}]"""),
                Triple("Tablets", "People on a tablet", """[{"field":"device","operator":"equals","value":"Tablet","logic":"AND"}]"""),
                Triple(
                    "Latest version",
                    "People on version 2.4",
                    """[{"field":"browser","operator":"contains","value":"2.4","logic":"AND"}]"""
                ),
            )
        } else listOf(
            Triple(
                "Mobile visitors",
                "Visitors using mobile devices",
                """[{"field":"device","operator":"equals","value":"Mobile","logic":"AND"}]"""
            ),
            Triple(
                "US traffic",
                "Visitors from the United States",
                """[{"field":"country","operator":"equals","value":"US","logic":"AND"}]"""
            ),
            Triple(
                "Chrome desktop users",
                "Desktop visitors using Chrome",
                """[{"field":"browser","operator":"equals","value":"Chrome","logic":"AND"},""" +
                        """{"field":"device","operator":"equals","value":"Desktop","logic":"AND"}]"""
            ),
        )
        for ((name, description, filtersJson) in segments) {
            Segments.insert {
                it[id] = UUID.randomUUID()
                it[Segments.projectId] = projectId
                it[Segments.name] = name
                it[Segments.description] = description
                it[Segments.filtersJson] = filtersJson
            }
        }
    }
}
