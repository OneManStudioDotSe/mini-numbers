package se.onemanstudio.core

import com.github.benmanes.caffeine.cache.Cache
import com.github.benmanes.caffeine.cache.Caffeine
import io.ktor.http.*
import io.ktor.server.application.*
import io.ktor.server.auth.*
import io.ktor.server.auth.jwt.*
import io.ktor.server.response.*
import io.ktor.server.sessions.*
import org.jetbrains.exposed.v1.core.*
import org.jetbrains.exposed.v1.jdbc.*
import org.jetbrains.exposed.v1.jdbc.transactions.transaction
import se.onemanstudio.api.models.ApiError
import se.onemanstudio.config.models.AppConfig
import se.onemanstudio.core.models.LoginAttempt
import se.onemanstudio.core.models.UserSession
import se.onemanstudio.db.RefreshTokens
import se.onemanstudio.db.Users
import java.security.MessageDigest
import java.time.Duration


/**
 * Verify username and password, checking the database first then `.env` config.
 *
 * Authentication is **BCrypt-only** — plain-text passwords in the config are
 * rejected with an error log. The function also enforces brute-force protection:
 * after 5 consecutive failures for the same username from the same address, that
 * address is locked out of the account for 15 minutes (tracked via a Caffeine cache
 * that auto-expires after 15 min of inactivity). The lock is per address so that a
 * stranger cannot keep the real owner out by guessing wrong on purpose.
 *
 * ## Lookup order
 * 1. Query the `users` table for an active user with a matching username.
 * 2. If no DB user is found (e.g. during setup or for legacy `.env`-only
 *    installs), fall back to the admin credentials from [AppConfig].
 *
 * @param username Username to verify.
 * @param password Plain-text password (compared against BCrypt hash).
 * @param clientIp Address of the caller; only used in memory as part of the lockout key.
 * @param config   Application configuration (fallback credentials).
 * @param logger   Logger for audit trail of login attempts.
 * @return `true` if credentials are valid, `false` otherwise.
 */
/** Tracks failed login attempts by username and client address. Expires after 15 min of inactivity. */
private val loginAttempts: Cache<String, LoginAttempt> = Caffeine.newBuilder()
    .expireAfterAccess(Duration.ofMinutes(15))
    .maximumSize(10_000)
    .build()

fun verifyCredentials(
    username: String,
    password: String,
    clientIp: String,
    config: AppConfig,
    logger: org.slf4j.Logger
): Boolean {
    // Check if this address is locked out of this username
    val attempt = loginAttempts.get("$username|$clientIp") { LoginAttempt() }
        ?: error("Login attempt tracking failed for user: $username")
    val now = System.currentTimeMillis()
    val lockoutUntil = attempt.lockoutUntil.get()

    if (lockoutUntil > now) {
        val remainingSeconds = (lockoutUntil - now) / 1000
        logger.warn("Login attempt for locked-out username: $username (${remainingSeconds}s remaining)")
        return false
    }
    clearLapsedLockout(attempt, now)

    // Try database-backed authentication first (RBAC-aware)
    val dbUser = try {
        transaction {
            Users.selectAll().where { Users.username eq username }.singleOrNull()
        }
    } catch (@Suppress("TooGenericExceptionCaught", "SwallowedException") e: Exception) {
        null // DB not available yet (setup mode)
    }

    val passwordMatches: Boolean
    if (dbUser != null) {
        // DB-backed user found; a deactivated account must not fall through to the .env fallback
        if (!dbUser[Users.isActive]) {
            recordFailedAttempt(username, attempt, logger)
            logger.warn("Failed authentication - deactivated user: $username")
            return false
        }
        val storedHash = dbUser[Users.passwordHash]
        passwordMatches = try {
            Passwords.verify(password, storedHash)
        } catch (@Suppress("TooGenericExceptionCaught") e: Exception) {
            logger.error("Password verification error: ${e.message}")
            false
        }
    } else {
        // Fall back to .env config (backward compat / setup mode / no users in DB yet)
        if (username != config.security.adminUsername) {
            recordFailedAttempt(username, attempt, logger)
            logger.warn("Failed authentication - unknown username: $username")
            return false
        }

        logger.debug("Attempting fallback authentication for admin via .env config")
        passwordMatches = try {
            if (Passwords.isBcryptHash(config.security.adminPassword)) {
                Passwords.verify(password, config.security.adminPassword)
            } else {
                logger.error("Admin password in config is not BCrypt-hashed.")
                false
            }
        } catch (@Suppress("TooGenericExceptionCaught") e: Exception) {
            logger.error("Password verification error: ${e.message}")
            false
        }
    }

    if (passwordMatches) {
        attempt.failedAttempts.set(0)
        attempt.lockoutUntil.set(0)
        logger.info("Successful authentication for user: $username")
        return true
    } else {
        recordFailedAttempt(username, attempt, logger)
        logger.warn("Failed authentication - invalid password for user: $username")
        return false
    }
}

/**
 * Look up a user's role from the database.
 * Returns "admin" if the user is not found in the DB (backward compat with .env-only auth).
 */
fun getUserRole(username: String): String {
    return try {
        transaction {
            Users.selectAll().where {
                Users.username eq username
            }.singleOrNull()?.get(Users.role) ?: "admin"
        }
    } catch (@Suppress("TooGenericExceptionCaught") _: Exception) {
        "admin" // DB not available, default to admin for .env-based auth
    }
}

/**
 * Resolve the role a user has *right now*, so that role changes, deactivation and deletion
 * take effect on the next request instead of at session/token expiry.
 *
 * @return the current role, or `null` when the account no longer exists or is inactive.
 *         When the users table is empty (`.env`-only installs) or the DB is unavailable,
 *         the role carried by the session/token is returned unchanged.
 */
fun resolveActiveRole(username: String, carriedRole: String): String? {
    return try {
        transaction {
            val row = Users.selectAll().where { Users.username eq username }.singleOrNull()
            when {
                row == null -> if (Users.selectAll().count() == 0L) carriedRole else null
                !row[Users.isActive] -> null
                else -> row[Users.role]
            }
        }
    } catch (@Suppress("TooGenericExceptionCaught", "SwallowedException") e: Exception) {
        carriedRole // DB not available yet (setup mode)
    }
}

/**
 * True when the user signed out or changed their password after this session or API token was created
 * (`users.sessions_valid_from`), which rejects every cookie and token of theirs issued before that moment.
 */
fun sessionIsCutOff(username: String, createdAtMillis: Long): Boolean {
    return try {
        transaction {
            val validFrom = Users.selectAll().where { Users.username eq username }.singleOrNull()?.get(Users.sessionsValidFrom)
            validFrom != null && createdAtMillis < validFrom
        }
    } catch (@Suppress("TooGenericExceptionCaught", "SwallowedException") e: Exception) {
        false // DB not available yet (setup mode)
    }
}

private const val MILLIS_PER_SECOND = 1000L

/** Shortest password accepted anywhere a password is set. */
const val MIN_PASSWORD_LENGTH = 8

/**
 * Give [username] a new password and sign that account out everywhere (cookie sessions and refresh tokens).
 * Used by the dashboard's "Change password" and by the `reset-password` command.
 *
 * @return false when there is no such user.
 */
fun setPassword(username: String, newPassword: String): Boolean {
    val hashed = Passwords.hash(newPassword)
    return transaction {
        val updated = Users.update({ Users.username eq username }) {
            it[passwordHash] = hashed
            it[sessionsValidFrom] = System.currentTimeMillis()
        }
        if (updated > 0) RefreshTokens.deleteWhere { RefreshTokens.username eq username }
        updated > 0
    }
}

/** Sign this user out everywhere: cookie sessions and API tokens issued before now, and every refresh token. */
fun cutOffSessions(username: String) {
    transaction {
        Users.update({ Users.username eq username }) { it[sessionsValidFrom] = System.currentTimeMillis() }
        RefreshTokens.deleteWhere { RefreshTokens.username eq username }
    }
}

/**
 * A lockout that has ended starts the count again, so one typo afterwards is the first failure and not the sixth.
 */
internal fun clearLapsedLockout(attempt: LoginAttempt, now: Long) {
    val lockoutUntil = attempt.lockoutUntil.get()
    if (lockoutUntil in 1..now) {
        attempt.failedAttempts.set(0)
        attempt.lockoutUntil.set(0)
    }
}

/**
 * Record a failed login attempt and apply lockout if threshold exceeded
 * Threshold: 5 failed attempts = 15 minute lockout
 */
fun recordFailedAttempt(identifier: String, attempt: LoginAttempt, logger: org.slf4j.Logger) {
    val failedCount = attempt.failedAttempts.incrementAndGet()

    if (failedCount >= 5) {
        // Lock out for 15 minutes
        val lockoutUntil = System.currentTimeMillis() + (15 * 60 * 1000)
        attempt.lockoutUntil.set(lockoutUntil)
        logger.warn("SECURITY ALERT: Account '$identifier' locked out for 15 minutes after $failedCount failed login attempts")
    } else {
        logger.info("Failed login attempt #$failedCount for: $identifier")
    }
}

/**
 * Install Ktor authentication plugins — cookie sessions + JWT.
 *
 * ## Cookie sessions (`"admin-session"`)
 * Used by the browser-based admin panel. The session cookie is:
 * - `HttpOnly` (not accessible from JavaScript — prevents XSS theft).
 * - `Secure` in production (requires HTTPS).
 * - `SameSite=Strict` (prevents CSRF by refusing cross-origin requests).
 * - Valid for 7 days, but a 4-hour absolute lifetime is enforced
 *   server-side inside the `validate` block, which also rejects cookies issued
 *   before the user's last logout or password change (`users.sessions_valid_from`).
 *
 * ## JWT (`"api-jwt"`)
 * Used for programmatic API access (e.g. CI/CD integrations, mobile apps).
 * Tokens are signed with HMAC-SHA256 using the server salt as the secret.
 * The verifier is looked up per request, so tokens issued right after the
 * first-run setup validate without a restart (before `JwtService.init` every
 * token is rejected).
 *
 * @param config Application configuration (used for cookie `Secure` flag).
 */
fun Application.configureSecurity(config: AppConfig) {
    install(Sessions) {
        cookie<UserSession>("mini_numbers_session") {
            cookie.path = "/"
            cookie.maxAgeInSeconds = 60 * 60 * 24 * 7 // 7 days
            cookie.httpOnly = true
            cookie.secure = !config.server.isDevelopment // Secure in production (requires HTTPS)
            cookie.extensions["SameSite"] = "Strict"    // Prevent CSRF
            transform(SessionSigner)                    // Reject forged or edited cookies
            SessionSigner.cookieConfig = cookie         // so the Secure flag can follow the setup
        }
    }

    install(Authentication) {
        session<UserSession>("admin-session") {
            validate { session ->
                // Reject sessions older than 4 hours (absolute lifetime, measured from login)
                // and sessions from before the user's last logout or password change
                val maxSessionAge = 4 * 60 * 60 * 1000L
                if (System.currentTimeMillis() - session.createdAt > maxSessionAge ||
                    sessionIsCutOff(session.username, session.createdAt)
                ) {
                    null
                } else {
                    // Re-read role/active flag so demotion or deletion applies immediately
                    resolveActiveRole(session.username, session.role)?.let { session.copy(role = it) }
                }
            }
            challenge {
                val acceptsHtml = call.request.headers["Accept"]?.contains("text/html") == true
                if (acceptsHtml) {
                    call.respondRedirect("/login")
                } else {
                    call.respond(HttpStatusCode.Unauthorized,
                        ApiError.unauthorized("Authentication required"))
                }
            }
        }

        // JWT authentication for programmatic API access
        jwt("api-jwt") {
            realm = "Mini Numbers API"
            verifier { JwtService.getVerifier() } // null until initialised → challenge
            validate { credential ->
                val subject = credential.payload.subject
                val carriedRole = credential.payload.getClaim("role")?.asString() ?: "viewer"
                // Tokens from before the user's last logout or password change are dead, like cookies.
                // `iat` has whole seconds, so it is compared at the end of its second.
                val issuedAtMillis = credential.payload.issuedAt?.time?.plus(MILLIS_PER_SECOND - 1)
                val live = subject != null && issuedAtMillis != null && !sessionIsCutOff(subject, issuedAtMillis)
                if (live && resolveActiveRole(subject, carriedRole) != null) {
                    JWTPrincipal(credential.payload)
                } else null
            }
            challenge { _, _ ->
                call.respond(HttpStatusCode.Unauthorized,
                    ApiError.unauthorized("Invalid or expired token"))
            }
        }
    }
}

/**
 * Signs the session cookie with HMAC-SHA256 so a forged or edited cookie is rejected.
 *
 * The key is derived from `SERVER_SALT` (its own domain, separate from JWT and visitor
 * hashing). The Sessions plugin is installed once at boot, possibly before the setup
 * first-run setup has produced a salt, so the key and the cookie's `Secure` flag are bound from
 * `ServiceManager.initialize` rather than captured at install time. Until then every
 * cookie reads as "no session".
 */
object SessionSigner : SessionTransportTransformer {
    @Volatile private var delegate: SessionTransportTransformer? = null

    /** The live cookie settings; Ktor reads `secure` from this object on every send. */
    @Volatile var cookieConfig: CookieConfiguration? = null

    fun init(serverSalt: String, secureCookie: Boolean) {
        val key = MessageDigest.getInstance("SHA-256").digest("session-signing-key:$serverSalt".toByteArray())
        delegate = SessionTransportTransformerMessageAuthentication(key, "HmacSHA256")
        cookieConfig?.secure = secureCookie
    }

    override fun transformRead(transportValue: String): String? = delegate?.transformRead(transportValue)

    override fun transformWrite(transportValue: String): String =
        checkNotNull(delegate) { "SessionSigner is not initialised" }.transformWrite(transportValue)
}
