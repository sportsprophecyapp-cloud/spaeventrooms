import { Request, Response, NextFunction } from 'express';
import jwt from 'jsonwebtoken';import { query } from '../database/postgres';

const JWT_SECRET = process.env.JWT_SECRET ;
if (!JWT_SECRET) throw new Error('JWT_SECRET is not set');

export interface AuthRequest extends Request {
    user?: any; // Consider defining a proper User type
}

// 1. AUTHENTICATE: Verifies a valid JWT is present
export const authenticate = async (req: AuthRequest, res: Response, next: NextFunction) => {
    const token = req.headers.authorization?.split(' ')[1];

    if (!token) {
        return res.status(401).json({ message: 'Authentication token required' });
    }

    try {
        const decoded = jwt.verify(token, JWT_SECRET);
        req.user = decoded; try { const accountStatusResult = await query('SELECT is_banned, is_muted FROM users WHERE id = $1', [(decoded as any).id]); const accountStatus = accountStatusResult.rows[0]; if (accountStatus?.is_banned) { return res.status(403).json({ message: 'Account suspended' }); } const urlParts = (req.originalUrl || '').split('?')[0].split('/'); if (accountStatus?.is_muted && req.method !== 'GET' && urlParts[1] === 'api' && urlParts[2] === 'rooms' && (urlParts.includes('chat') || urlParts.includes('comments'))) { return res.status(403).json({ message: 'Account muted' }); } } catch (statusError) { /* Fix batch 3: status lookup failed - do not block the request on a lookup error. */ }
        next();
    } catch (error) {
        res.status(401).json({ message: 'Invalid or expired token' });
    }
};

// 1b. OPTIONAL AUTHENTICATE: For public read endpoints. If a valid JWT is
// present it is attached as req.user; otherwise the request continues as
// anonymous (req.user stays undefined). Never rejects.
export const optionalAuthenticate = async (req: AuthRequest, res: Response, next: NextFunction) => {
    const token = req.headers.authorization?.split(' ')[1];

    if (!token) {
        return next();
    }

    try {
        const decoded = jwt.verify(token, JWT_SECRET) as any;
        // Password-reset tokens are not session tokens
        if (decoded && !decoded.type) {
            req.user = decoded;
        }
    } catch (error) {
        // Invalid/expired token on a public route: treat as anonymous
    }
    next();
};

// 2. HAS PERMISSION: Checks for specific rights (NEW)
export const hasPermission = (required: string) => {
    return (req: AuthRequest, res: Response, next: NextFunction) => {
        const userPermissions = req.user?.permissions || [];

        // Super Admins can do anything
        if (userPermissions.includes('super_admin')) {
            return next();
        }

        // Check if user has the required permission
        if (!userPermissions.includes(required)) {
            return res.status(403).json({ message: `Forbidden: Requires '${required}' permission` });
        }

        next();
    };
};

// 3. IS ADMIN (DEPRECATED - Use hasPermission instead for granularity)
// Kept for backwards compatibility during transition.
export const isAdmin = (req: AuthRequest, res: Response, next: NextFunction) => {
    const userPermissions = req.user?.permissions || [];
    if (userPermissions.includes('super_admin') || userPermissions.includes('admin')) {
        return next();
    }
    return res.status(403).json({ message: 'Forbidden: Admin access required' });
};
