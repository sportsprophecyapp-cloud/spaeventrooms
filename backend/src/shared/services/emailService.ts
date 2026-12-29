import nodemailer from 'nodemailer';

// Production: Use environment variables for SMTP (SendGrid, AWS, Google Workspace, or Custom Domain)
const transporter = nodemailer.createTransport({
    host: process.env.SMTP_HOST || 'smtp.gmail.com', // Default to Gmail if not set (legacy support)
    port: parseInt(process.env.SMTP_PORT || '587'),
    secure: process.env.SMTP_SECURE === 'true', // true for 465, false for other ports
    auth: {
        user: process.env.EMAIL_USER,
        pass: process.env.EMAIL_PASS
    }
});

interface EmailOptions {
    to: string;
    subject: string;
    text: string;
    html: string;
}

export const sendEmail = async (options: EmailOptions) => {
    // First choice: Resend API (RESEND_API_KEY / RESEND_FROM_EMAIL)
    const resendApiKey = process.env.RESEND_API_KEY;
    const resendFromEmail = process.env.RESEND_FROM_EMAIL;
    if (resendApiKey && resendFromEmail) {
        try {
            const response = await fetch('https://api.resend.com/emails', {
                method: 'POST',
                headers: {
                    Authorization: `Bearer ${resendApiKey}`,
                    'Content-Type': 'application/json'
                },
                body: JSON.stringify({
                    from: `Events Arena <${resendFromEmail}>`,
                    to: [options.to],
                    subject: options.subject,
                    text: options.text,
                    html: options.html || options.text
                })
            });
            if (response.status === 200) {
                console.log(`[EMAIL SENT] Message sent to ${options.to} via Resend`);
                return true;
            }
            const errorBody = await response.text();
            console.error('[FATAL] Email could not be sent:', response.status, errorBody);
            return false;
        } catch (error) {
            console.error('[FATAL] Email could not be sent:', error);
            return false;
        }
    }

    // Second choice: SendGrid Web API (SENDGRID_API_KEY / SENDGRID_FROM_EMAIL)
    const sendGridApiKey = process.env.SENDGRID_API_KEY;
    const sendGridFromEmail = process.env.SENDGRID_FROM_EMAIL;
    if (sendGridApiKey && sendGridFromEmail) {
        try {
            const response = await fetch('https://api.sendgrid.com/v3/mail/send', {
                method: 'POST',
                headers: {
                    Authorization: `Bearer ${sendGridApiKey}`,
                    'Content-Type': 'application/json'
                },
                body: JSON.stringify({
                    personalizations: [{ to: [{ email: options.to }] }],
                    from: { email: sendGridFromEmail, name: 'Events Arena' },
                    subject: options.subject,
                    content: [
                        { type: 'text/plain', value: options.text },
                        { type: 'text/html', value: options.html || options.text }
                    ]
                })
            });
            if (response.status === 202) {
                console.log(`[EMAIL SENT] Message sent to ${options.to} via SendGrid`);
                return true;
            }
            const errorBody = await response.text();
            console.error('[FATAL] Email could not be sent:', response.status, errorBody);
            return false;
        } catch (error) {
            console.error('[FATAL] Email could not be sent:', error);
            return false;
        }
    }

    // Third choice: SMTP via nodemailer (EMAIL_USER / EMAIL_PASS)
    // FALLBACK: If authentication is missing/default, Log to Console (Dev Mode)
    const isConfigured = process.env.EMAIL_USER && process.env.EMAIL_PASS;

    if (!isConfigured) {
        console.log('\n🔵 ================= [DEV MODE: MOCK EMAIL] =================');
        console.log(`📨  To: ${options.to}`);
        console.log(`📝  Subject: ${options.subject}`);
        console.log(`🔗  Body Preview: ${options.text || options.html}`);
        console.log('🔵 ==========================================================\n');
        return false;
    }

    try {
        const info = await transporter.sendMail({
            from: `"Events Arena" <${process.env.EMAIL_USER}>`,
            ...options
        });
        console.log(`[EMAIL SENT] Message sent: ${info.messageId}`);
        return true;
    } catch (error) {
        console.error('[FATAL] Email could not be sent:', error);
        return false;
    }
};
