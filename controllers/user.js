const createError = require("http-errors");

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
    // TODO: validate req.body, then INSERT via model/query
    res.status(201).json({ message: "User Created" });
  } catch (error) {
    next(createError(422, error.message));
  }
};

// Update user
const update = async (req, res, next) => {
  try {
    // TODO: validate req.body, then UPDATE via model/query
    res.status(200).json({ message: "User Updated" });
  } catch (error) {
    next(createError(422, error.message));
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
