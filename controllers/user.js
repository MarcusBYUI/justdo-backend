const Joi = require("joi");
const createError = require("http-errors");

// ---- Request validation schemas ----

const createUserSchema = Joi.object({
  fullName: Joi.string().trim().min(2).max(100).required(),
  email: Joi.string().trim().lowercase().email().required(),
  password: Joi.string().min(8).max(128).required(),
});

const updateUserSchema = Joi.object({
  fullName: Joi.string().trim().min(2).max(100).optional(),
  email: Joi.string().trim().lowercase().email().optional(),
  password: Joi.string().min(8).max(128).optional(),
}).min(1);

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

// Delete user
const remove = async (req, res, next) => {
  try {
    // TODO: DELETE via model/query
    res.status(200).json({ message: "User Deleted" });
  } catch (error) {
    next(createError(500, error.message));
  }
};

module.exports = { list, get, create, update, remove };
