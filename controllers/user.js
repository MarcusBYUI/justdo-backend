const bcrypt = require("bcryptjs");
const Joi = require("joi");
const createError = require("http-errors");

const {
  findByIdWithPassword,
  updateProfile,
  updatePassword,
  toPublicUser,
} = require("../model/user");

// ---- Request validation schemas ----

const createUserSchema = Joi.object({
  fullName: Joi.string().trim().min(2).max(100).required(),
  email: Joi.string().trim().lowercase().email().required(),
  password: Joi.string().min(5).max(128).required(),
});

const updateUserSchema = Joi.object({
  fullName: Joi.string().trim().min(2).max(100).optional(),
  email: Joi.string().trim().lowercase().email().optional(),
  password: Joi.string().min(5).max(128).optional(),
}).min(1);

// Data URL for the current user's own profile. `null` clears the avatar.
// NOTE: email is intentionally absent — accounts can't change their email address.
const MAX_AVATAR_BYTES = 512 * 1024; // 512 KB after base64 decode
const updateMeSchema = Joi.object({
  fullName: Joi.string().trim().min(2).max(100).optional(),
  avatar: Joi.string().max(1024 * 1024).allow(null).optional(),
}).min(1);

const changePasswordSchema = Joi.object({
  currentPassword: Joi.string().required(),
  newPassword: Joi.string().min(5).max(128).required(),
});

// Validate the decoded bytes actually look like the claimed image type
// (magic-byte check) so arbitrary data can't be stored under an image MIME.
const MAGIC_BYTES = {
  "image/png": [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a],
  "image/jpeg": [0xff, 0xd8, 0xff],
  "image/gif": [0x47, 0x49, 0x46, 0x38], // "GIF8"
  "image/webp": [0x52, 0x49, 0x46, 0x46], // "RIFF" — webp files start with RIFF
};
const isImageBuffer = (buffer, mime) => {
  const magic = MAGIC_BYTES[mime];
  if (!magic) return false;
  return magic.every((byte, index) => buffer[index] === byte);
};

// List users
const list = async (req, res, next) => {
  try {
    // TODO: SELECT via model/query
    res.status(200).json([]);
  } catch (error) {
    next(createError(500, error.message));
  }
};

// Get single user
const get = async (req, res, next) => {
  try {
    // TODO: SELECT by req.params.id via model/query
    res.status(200).json({});
  } catch (error) {
    next(createError(500, error.message));
  }
};

// Create user
const create = async (req, res, next) => {
  try {
    await createUserSchema.validateAsync(req.body);
    // TODO: INSERT validated fields via model/query
    res.status(201).json({ message: "User Created" });
  } catch (error) {
    if (error.isJoi) {
      return next(createError(422, error.message));
    }
    next(createError(500, error.message));
  }
};

// Update user
const update = async (req, res, next) => {
  try {
    await updateUserSchema.validateAsync(req.body);
    // TODO: UPDATE validated fields via model/query
    res.status(200).json({ message: "User Updated" });
  } catch (error) {
    if (error.isJoi) {
      return next(createError(422, error.message));
    }
    next(createError(500, error.message));
  }
};

/**
 * PUT /user/me — update the authenticated user's own profile.
 * Body: { fullName?, avatar? } where avatar is a `data:image/...;base64,...`
 * URL or null to remove it. Email is immutable (not part of this endpoint).
 */
const updateMe = async (req, res, next) => {
  try {
    const { fullName, avatar } = await updateMeSchema.validateAsync(req.body);
    const userId = req.user.id;

    let avatarBuffer;
    let avatarMime;
    if (avatar !== undefined) {
      if (avatar === null) {
        avatarBuffer = null;
        avatarMime = null;
      } else {
        const match = avatar.match(/^data:(image\/(?:jpeg|png|webp|gif));base64,(.+)$/);
        if (!match) {
          return next(createError(422, "Avatar must be a PNG, JPEG, WebP or GIF image"));
        }
        avatarBuffer = Buffer.from(match[2], "base64");
        avatarMime = match[1];
        if (avatarBuffer.length > MAX_AVATAR_BYTES) {
          return next(createError(422, "Avatar image is too large (max 512 KB)"));
        }
        if (!isImageBuffer(avatarBuffer, avatarMime)) {
          return next(createError(422, "Avatar file is not a valid image"));
        }
      }
    }

    const updated = await updateProfile(userId, {
      fullName,
      avatar: avatarBuffer,
      avatarMime,
    });
    res.status(200).json({ user: toPublicUser(updated) });
  } catch (error) {
    if (error.isJoi) {
      return next(createError(422, error.message));
    }
    next(createError(500, error.message));
  }
};

/**
 * PUT /user/me/password — change the authenticated user's password.
 * Body: { currentPassword, newPassword }
 */
const changePassword = async (req, res, next) => {
  try {
    const { currentPassword, newPassword } = await changePasswordSchema.validateAsync(req.body);

    const user = await findByIdWithPassword(req.user.id);
    if (!user) {
      return next(createError(404, "User not found"));
    }

    const valid = await bcrypt.compare(currentPassword, user.password);
    if (!valid) {
      return next(createError(401, "Current password is incorrect"));
    }

    const hashed = await bcrypt.hash(newPassword, 10);
    await updatePassword(user.id, hashed);

    res.status(200).json({ message: "Password updated" });
  } catch (error) {
    if (error.isJoi) {
      return next(createError(422, error.message));
    }
    next(createError(500, error.message));
  }
};

// Delete user
const remove = async (req, res, next) => {
  try {
    // TODO: DELETE via model/query
    res.status(200).json({ message: "User Deleted" });
  } catch (error) {
    next(createError(500, error.message));
  }
};

module.exports = { list, get, create, update, updateMe, changePassword, remove };
