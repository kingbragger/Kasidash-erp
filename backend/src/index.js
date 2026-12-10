import express from 'express';
import helmet from 'helmet';
import cors from 'cors';
import rateLimit from 'express-rate-limit';
import dotenv from 'dotenv';
import path from 'path';

import authRoutes from './routes/auth.js';
import companiesRoutes from './routes/companies.js';
import employeesRoutes from './routes/employees.js';
import rolesRoutes from './routes/roles.js';
import permissionsRoutes from './routes/permissions.js';
import badgesRoutes from './routes/badges.js';
import auditLogsRoutes from './routes/audit-logs.js';
import customersRoutes from './routes/customers.js';
import leadsRoutes from './routes/leads.js';
import opportunitiesRoutes from './routes/opportunities.js';
import productsRoutes from './routes/products.js';
import quotesRoutes from './routes/quotes.js';
import invoicesRoutes from './routes/invoices.js';
import financialRoutes from './routes/financial.js';
import whatsappRoutes from './routes/webhooks/whatsapp.js';
import aiRoutes from './routes/ai.js';
import subscriptionsRoutes from './routes/subscriptions.js';
import departmentsRoutes from './routes/departments.js';
import payrollRoutes from './routes/payroll.js';
import hrRoutes from './routes/hr.js';
import recruitmentRoutes from './routes/recruitment.js';
import procurementRoutes from './routes/procurement.js';
import inventoryRoutes from './routes/inventory.js';
import manufacturingRoutes from './routes/manufacturing.js';
import projectsRoutes from './routes/projects.js';
import ticketsRoutes from './routes/tickets.js';
import communicationRoutes from './routes/communication.js';
import documentsRoutes from './routes/documents.js';
import performanceRoutes from './routes/performance.js';
import workflowRoutes from './routes/workflow.js';
import integrationsRoutes from './routes/integrations.js';

import { errorHandler, notFound } from './middleware/error.js';
import { requestLogger } from './middleware/logger.js';

dotenv.config({ path: path.resolve(process.cwd(), '..', '.env') });

const app = express();
const PORT = process.env.PORT || 5000;

// Trust proxy (important when behind load balancers / cloud platforms)
app.set('trust proxy', 1);

// Security headers
app.use(helmet({
  crossOriginEmbedderPolicy: false,
  contentSecurityPolicy: process.env.NODE_ENV === 'production' ? undefined : false,
}));

// CORS - allow configured frontend URL and any Kilo workspace preview origin
const allowedOrigins = [process.env.FRONTEND_URL, 'http://localhost:5173'].filter(Boolean);
app.use(cors({
  origin: (origin, callback) => {
    // Allow requests with no origin (mobile apps, curl, etc.)
    if (!origin) return callback(null, true);
    // Allow configured origins
    if (allowedOrigins.includes(origin)) return callback(null, true);
    // Allow any HTTPS origin from Kilo workspace preview or custom domains
    if (origin.includes('.kasidash.co.za') || origin.includes('kilo') || origin.endsWith('.kilo.ai')) {
      return callback(null, true);
    }
    callback(null, true); // Permissive for development
  },
  credentials: true,
}));

// Rate limiting
const globalLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 1000,
  standardHeaders: true,
  legacyHeaders: false,
  message: { error: 'Too many requests, please try again later.' },
});
app.use(globalLimiter);

// Body parsing
app.use(express.json({ limit: '10mb' }));
app.use(express.urlencoded({ extended: true, limit: '10mb' }));

// Request logging
app.use(requestLogger);

// Health check
app.get('/health', (_req, res) => {
  res.json({ status: 'ok', service: 'kasidash-erp-backend', time: new Date().toISOString() });
});

// API routes
app.use('/api/auth', authRoutes);
app.use('/api/companies', companiesRoutes);
app.use('/api/employees', employeesRoutes);
app.use('/api/roles', rolesRoutes);
app.use('/api/permissions', permissionsRoutes);
app.use('/api/badges', badgesRoutes);
app.use('/api/audit-logs', auditLogsRoutes);
app.use('/api/customers', customersRoutes);
app.use('/api/leads', leadsRoutes);
app.use('/api/opportunities', opportunitiesRoutes);
app.use('/api/products', productsRoutes);
app.use('/api/quotes', quotesRoutes);
app.use('/api/invoices', invoicesRoutes);
app.use('/api/financial', financialRoutes);
app.use('/api/webhooks/whatsapp', whatsappRoutes);
app.use('/api/ai', aiRoutes);
app.use('/api/subscriptions', subscriptionsRoutes);
app.use('/api/departments', departmentsRoutes);
app.use('/api/payroll', payrollRoutes);
app.use('/api/hr', hrRoutes);
app.use('/api/recruitment', recruitmentRoutes);
app.use('/api/procurement', procurementRoutes);
app.use('/api/inventory', inventoryRoutes);
app.use('/api/manufacturing', manufacturingRoutes);
app.use('/api/projects', projectsRoutes);
app.use('/api/tickets', ticketsRoutes);
app.use('/api/communication', communicationRoutes);
app.use('/api/documents', documentsRoutes);
app.use('/api/performance', performanceRoutes);
app.use('/api/workflow', workflowRoutes);
app.use('/api/integrations', integrationsRoutes);

// 404
app.use(notFound);

// Error handler (must be last)
app.use(errorHandler);

app.listen(PORT, '0.0.0.0', () => {
  console.log(`[KasiDash ERP] Backend running on 0.0.0.0:${PORT}`);
  console.log(`[KasiDash ERP] Environment: ${process.env.NODE_ENV || 'development'}`);
  console.log(`[KasiDash ERP] Owner: KasiDash & BuildForge (Pty) Ltd`);
});

export default app;
