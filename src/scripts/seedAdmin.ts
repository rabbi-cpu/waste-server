import { ObjectId } from 'mongodb';
import { env } from '../config/env.js';

/**
 * Development-only defaults. The seed script refuses to use the default
 * password when NODE_ENV=production.
 */
const DEV_ADMIN_DEFAULTS = {
  name: 'Platform Admin',
  email: 'admin@smartwaste.local',
  password: 'Admin@12345',
} as const;

interface AdminSeedConfig {
  name: string;
  email: string;
  password: string;
  usingDefaultPassword: boolean;
}

function resolveAdminSeedConfig(): AdminSeedConfig {
  const name = (env.ADMIN_NAME || DEV_ADMIN_DEFAULTS.name).trim();
  const email = (env.ADMIN_EMAIL || DEV_ADMIN_DEFAULTS.email).trim().toLowerCase();
  const usingDefaultPassword = !env.ADMIN_PASSWORD;
  const password = env.ADMIN_PASSWORD ?? DEV_ADMIN_DEFAULTS.password;

  if (env.NODE_ENV === 'production') {
    if (usingDefaultPassword || password === DEV_ADMIN_DEFAULTS.password) {
      throw new Error(
        'ADMIN_PASSWORD must be explicitly set to a strong, non-default value when seeding in production.',
      );
    }
  }

  return { name, email, password, usingDefaultPassword };
}

function logFailure(error: unknown): void {
  console.error('[seed:admin] Failed:', error instanceof Error ? error.message : error);
  process.exitCode = 1;
}

async function seedAdmin(): Promise<void> {
  // Validate configuration BEFORE loading Better Auth. The MongoDB adapter
  // starts connecting and building indexes as soon as it is initialized, so
  // importing it first would keep a failing process alive (or log noisy
  // topology errors) when the admin config is rejected.
  let config: AdminSeedConfig;
  try {
    config = resolveAdminSeedConfig();
  } catch (error) {
    logFailure(error);
    return;
  }

  const { name, email, password, usingDefaultPassword } = config;

  const [
    { authDb, closeAuthDB, connectAuthDB, getAuth },
    { connectDB, disconnectDB },
    { User },
  ] = await Promise.all([
    import('../config/auth.js'),
    import('../config/db.js'),
    import('../models/User.js'),
  ]);

  try {
    await Promise.all([connectDB(), connectAuthDB()]);

    const existingUser = await User.findOne({ email }).select('email role isActive').lean();

    if (existingUser) {
      if (existingUser.role === 'ADMIN') {
        console.info(`[seed:admin] Admin account already exists: ${email}. No changes made.`);
        return;
      }

      throw new Error(
        `A non-admin user already exists with email "${email}". Refusing to elevate an existing account.`,
      );
    }

    // Use Better Auth's own sign-up API so the password is hashed with its
    // configured algorithm and the linked credential `account` record is
    // created exactly as a normal registration would create it.
    const signUpResult = await getAuth().api.signUpEmail({
      body: { name, email, password },
    });

    const userId = signUpResult.user.id;

    try {
      const promotedUser = await User.findOneAndUpdate(
        { _id: new ObjectId(userId), email },
        { $set: { role: 'ADMIN', isActive: true } },
        { returnDocument: 'after', runValidators: true },
      ).lean();

      if (!promotedUser || promotedUser.role !== 'ADMIN' || promotedUser.isActive !== true) {
        throw new Error('The seeded user could not be promoted to an active ADMIN account.');
      }

      // signUpEmail may create a session; a seed run should not leave a live
      // session behind for the initial admin.
      await authDb.collection('session').deleteMany({ userId: new ObjectId(userId) });
    } catch (error) {
      // Remove partially-created Better Auth records so re-running is clean.
      await Promise.all([
        authDb.collection('session').deleteMany({ userId: new ObjectId(userId) }),
        authDb.collection('account').deleteMany({ userId: new ObjectId(userId) }),
        authDb.collection('user').deleteOne({ _id: new ObjectId(userId) }),
      ]);
      throw error;
    }

    console.info(`[seed:admin] Admin account created: ${email}`);

    if (usingDefaultPassword) {
      console.warn(
        '[seed:admin] A development default password was used. Set ADMIN_PASSWORD to a strong secret before deploying.',
      );
    }
  } catch (error) {
    logFailure(error);
  } finally {
    // Always release both clients so the process exits promptly.
    await Promise.allSettled([disconnectDB(), closeAuthDB()]);
  }
}

void seedAdmin();
