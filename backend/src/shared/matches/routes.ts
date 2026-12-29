import { Router } from 'express';
import { getMatchesByLeague } from './controller';
import { optionalAuthenticate } from '../auth/middleware';

const router = Router({ mergeParams: true });

// Match listings are public reads (mirrors the soccer room router, whose
// GET /matches is unauthenticated). A valid token, when sent, only
// personalises the result (matches the user already picked are filtered).
router.get('/', optionalAuthenticate, getMatchesByLeague);

export default router;
