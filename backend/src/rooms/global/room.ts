import { BaseRoom } from '../roomFactory';
import { Server } from 'socket.io';
import chatRoutes from '../../shared/chat/routes';

export class GlobalLobbyRoom extends BaseRoom {
    constructor() {
        super({
            roomId: 'global_lobby',
            displayName: 'Global Arena Lobby'
        });
    }

    initRoutes(): void {
        // The global lobby mainly uses the shared chat routes
        this.router.use('/chat', chatRoutes);
    }

    // Flash Call relay state (Batch 6, fix D6): until now the backend had NO
    // flash_call_* handler anywhere, so the Creator Remote's emits were
    // silently dropped and the audience/overlay never received anything.
    // One active call per namespace, held in memory; late joiners and
    // reloaded clients are handed the in-progress call on connect.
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
            console.log(`User joined Global Lobby: ${socket.id}`);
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
