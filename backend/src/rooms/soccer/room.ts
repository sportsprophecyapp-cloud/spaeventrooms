import { BaseRoom } from '../roomFactory';
import { Server } from 'socket.io';
import { query } from '../../shared/database';
import { authenticate, AuthRequest, isAdmin } from '../../shared/auth/middleware';
import { fetchLiveMatches } from '../../shared/services/footballApi';


export class SoccerRoom extends BaseRoom {
    constructor() {
        super({
            roomId: 'soccer',
            displayName: 'Soccer Arena'
        });
    }

    initRoutes(): void {
        // CORRECT, SINGLE DEFINITION FOR MATCHES
        this.router.get('/matches', async (req, res) => {
            try {
                const { league } = req.query;
                let leagueClause = "";
                const params: any[] = [];

                if (league) {
                    leagueClause = "AND league = $1";
                    params.push(league);
                }

                const result = await query(`
                    SELECT * FROM soccer_matches 
                    WHERE start_time > NOW() - INTERVAL '6 hours' 
                    AND start_time < NOW() + INTERVAL '48 hours'
                    ${leagueClause}
                    ORDER BY 
                        CASE WHEN status = 'live' THEN 1 ELSE 2 END,
                        start_time ASC
                `, params);
                res.json(Array.isArray(result.rows) ? result.rows : []);
            } catch (err) {
                res.json([]);
            }
        });

        this.router.get('/my-calls', authenticate, async (req: AuthRequest, res) => {
            try {
                const result = await query(
                    'SELECT match_id, prediction_data FROM soccer_predictions WHERE user_id = $1',
                    [req.user.id]
                );
                res.json(result.rows);
            } catch (err) {
                res.status(500).json({ error: 'Failed to fetch your calls' });
            }
        });

        this.router.post('/predictions/match', authenticate, async (req: AuthRequest, res) => {
            const { matchId, pick } = req.body;
            const userId = req.user?.id;
            if (!matchId || !pick) return res.status(400).json({ message: 'matchId and pick are required' });

            try {
                const matchCheck = await query('SELECT start_time, status FROM soccer_matches WHERE match_id = $1', [matchId]);
                if (matchCheck.rows.length === 0 || matchCheck.rows[0].status !== 'scheduled' || new Date(matchCheck.rows[0].start_time) <= new Date()) {
                    return res.status(400).json({ message: 'This match has already started!' });
                }

                const existing = await query(
                    'SELECT id FROM soccer_predictions WHERE user_id = $1 AND match_id = $2',
                    [userId, matchId]
                );

                if (existing.rows.length > 0) {
                    return res.status(400).json({ message: 'Your call is already locked in for this match!' });
                }

                await query(`
                    INSERT INTO soccer_predictions (user_id, match_id, prediction_data, result)
                    VALUES ($1, $2, $3, 'pending')
                `, [userId, matchId, JSON.stringify({ pick })]);

                res.json({ success: true, message: 'Call Transmitted & Locked!' });
            } catch (err) {
                res.status(500).json({ error: 'Internal Server Error' });
            }
        });

        this.router.post('/refresh', authenticate, isAdmin, async (req, res) => {
            try {
                await fetchLiveMatches();
                res.json({ success: true, message: 'Arena data refreshed' });
            } catch (err) {
                res.status(500).json({ error: 'Refresh failed' });
            }
        });
    }

    // Flash Call relay state (Batch 6, fix D6): until now the backend had NO
    // flash_call_* handler anywhere, so the Creator Remote's emits were
    // silently dropped and the audience/overlay never received anything.
    // One active call per namespace, held in memory; late joiners and
    // reloaded clients are handed the in-progress call on connect.
    // (The current frontend maps soccer to the global_lobby namespace, but
    // the relay lives here too so this namespace behaves identically.)
    private activeFlashCall: any = null;
    private flashVotes = { home: 0, away: 0 };

    private flashPercentages(): { home: number; away: number } {
        const total = this.flashVotes.home + this.flashVotes.away;
        if (total === 0) return { home: 50, away: 50 };
        const home = Math.round((this.flashVotes.home / total) * 100);
        return { home, away: 100 - home };
    }

    initSocket(io: Server): void {
        this.ioNamespace = io.of(`/rooms/${this.roomId}`);
        this.ioNamespace.on('connection', (socket) => {
            // Private user:<id> channels only ever join on the default
            // namespace after JWT verification (SocketService) - never here.
            socket.on('join_room', (room) => {
                if (typeof room === 'string' && room.startsWith('user:')) return;
                socket.join(room);
            });

            // If a Flash Call is already live, bring this socket up to date
            // (covers page reloads and late arrivals).
            if (this.activeFlashCall) {
                socket.emit('flash_call_start', this.activeFlashCall);
                socket.emit('flash_call_update', this.flashPercentages());
            }

            socket.on('flash_call_start', (data) => {
                if (!data || typeof data.question !== 'string' || !data.question.trim()) return;
                this.activeFlashCall = {
                    roomId: data.roomId || this.roomId,
                    question: data.question,
                    optionA: data.optionA || 'YES',
                    optionB: data.optionB || 'NO',
                    duration: data.duration || 60
                };
                this.flashVotes = { home: 0, away: 0 };
                this.ioNamespace?.emit('flash_call_start', this.activeFlashCall);
            });

            socket.on('flash_call_vote', (data) => {
                if (!this.activeFlashCall) return;
                if (data?.option === 'home') this.flashVotes.home += 1;
                else if (data?.option === 'away') this.flashVotes.away += 1;
                else return;
                this.ioNamespace?.emit('flash_call_update', this.flashPercentages());
            });

            socket.on('flash_call_end', () => {
                this.activeFlashCall = null;
                this.flashVotes = { home: 0, away: 0 };
                this.ioNamespace?.emit('flash_call_end');
            });
        });
    }

    onSponsorUpdate(data: any): void {
        if (this.ioNamespace) {
            this.ioNamespace.emit('sponsor_update', data);
        }
    }
}
