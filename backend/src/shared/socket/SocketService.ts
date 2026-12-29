import { Server, Socket } from 'socket.io';
import jwt from 'jsonwebtoken';

if (!process.env.JWT_SECRET) throw new Error('JWT_SECRET is not set');
const JWT_SECRET: string = process.env.JWT_SECRET;

// Mini-batch (fix #14): socket identity comes ONLY from a verified JWT in
// socket.handshake.auth.token - the same secret and payload as the REST
// authenticate middleware. handshake.query.userId is never trusted.
class SocketService {
    private io: Server | null = null;
    private onlineUsers: Set<string> = new Set(); // Track online users

    public init(server: import('http').Server): void {
        this.io = new Server(server, {
            cors: {
                origin: [
                    'https://sportsprophecyapp.com',
                    'https://www.sportsprophecyapp.com',
                    'https://sportsprophecy-frontend.netlify.app',
                    'http://localhost:3000'
                ],
                credentials: true
            }
        });

        this.io.on('connection', (socket: Socket) => {
            // Verify the handshake token (if any). No/invalid token = anonymous:
            // the socket stays connected for public room traffic but never joins
            // a private user:<id> room and is not tracked as an online user.
            let userId: string | null = null;
            const token = socket.handshake.auth?.token as string | undefined;
            if (token) {
                try {
                    const decoded = jwt.verify(token, JWT_SECRET) as any;
                    // Password-reset tokens (type: 'reset') are not session tokens
                    if (decoded && !decoded.type && decoded.id != null) {
                        userId = String(decoded.id);
                    }
                } catch (error) {
                    userId = null;
                }
            }
            (socket as any).userId = userId;

            if (userId) {
                socket.join(`user:${userId}`);
                this.onlineUsers.add(userId);
                console.log(`User ${userId} connected. Online users: ${this.onlineUsers.size}`);
            }

            socket.on('disconnect', () => {
                if (userId) {
                    this.onlineUsers.delete(userId);
                    console.log(`User ${userId} disconnected. Online users: ${this.onlineUsers.size}`);
                }
            });
        });
    }

    public getIO(): Server | null {
        return this.io;
    }

    public getOnlineUserIds(): string[] {
        return Array.from(this.onlineUsers);
    }

    public emitToRoom(room: string, event: string, data: any): void {
        if (this.io) {
            this.io.to(room).emit(event, data);
        }
    }
}

export const socketService = new SocketService();
