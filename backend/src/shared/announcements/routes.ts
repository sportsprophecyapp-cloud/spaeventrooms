import { Router } from 'express';
import { getAnnouncements, createAnnouncement } from './controller';
import { authenticate, hasPermission } from '../auth/middleware';

const router = Router({ mergeParams: true });

router.get('/', getAnnouncements);
router.post('/', authenticate, hasPermission('can_create_rooms'), createAnnouncement);

export default router;
