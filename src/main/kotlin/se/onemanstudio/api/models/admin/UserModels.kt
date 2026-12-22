package se.onemanstudio.api.models.admin

import kotlinx.serialization.Serializable

@Serializable
data class CreateUserRequest(
    val username: String,
    val password: String,
    val role: String = "viewer"
)

@Serializable
data class UpdateUserRoleRequest(
    val role: String
)

@Serializable
data class UpdateUserActiveRequest(
    val isActive: Boolean
)

@Serializable
data class UserResponse(
    val id: String,
    val username: String,
    val role: String,
    val isActive: Boolean,
    val createdAt: String
)


/** Change the signed-in user's own password. */
@Serializable
data class ChangePasswordRequest(
    val currentPassword: String,
    val newPassword: String
)

/** Body of PUT /admin/privacy: STANDARD, STRICT or PARANOID. */
@Serializable
data class PrivacyModeRequest(val privacyMode: String)
