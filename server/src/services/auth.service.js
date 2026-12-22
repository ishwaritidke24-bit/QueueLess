import crypto from 'node:crypto';
import jwt from 'jsonwebtoken';
import User from '../models/user.model.js';

function getJwtConfig() {
  const secret = process.env.JWT_SECRET;
  if (!secret) {
    const error = new Error('JWT configuration is missing');
    error.statusCode = 500;
    throw error;
  }

  return {
    secret,
    expiresIn: process.env.JWT_EXPIRES_IN || '1d',
  };
}

function createHttpError(statusCode, message) {
  const error = new Error(message);
  error.statusCode = statusCode;
  return error;
}

function signToken(payload) {
  const { secret, expiresIn } = getJwtConfig();
  return jwt.sign(payload, secret, { expiresIn });
}

export async function registerUser({ name, email, password }) {
  const existing = await User.findOne({ email });
  if (existing) {
    throw createHttpError(409, 'Email is already registered');
  }

  const passwordHash = await User.hashPassword(password);
  const user = await User.create({
    name,
    email,
    passwordHash,
    role: 'patient',
  });

  const token = signToken({
    sub: user._id.toString(),
    role: user.role,
    isGuest: false,
  });

  return {
    token,
    user: user.toJSON(),
  };
}

export async function loginUser({ email, password }) {
  const user = await User.findOne({ email }).select('+passwordHash');
  if (!user) {
    throw createHttpError(401, 'Invalid email or password');
  }

  const isMatch = await user.comparePassword(password);
  if (!isMatch) {
    throw createHttpError(401, 'Invalid email or password');
  }

  const token = signToken({
    sub: user._id.toString(),
    role: user.role,
    isGuest: false,
  });

  return {
    token,
    user: user.toJSON(),
  };
}

export function createGuestSession({ displayName }) {
  const guestId = `guest_${crypto.randomUUID()}`;
  const token = signToken({
    sub: guestId,
    role: 'guest',
    isGuest: true,
    displayName,
  });

  return {
    token,
    guest: {
      id: guestId,
      displayName,
      role: 'guest',
      isGuest: true,
    },
  };
}
