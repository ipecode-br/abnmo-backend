import { INestApplication } from '@nestjs/common';

import type {
  CreateSurveySubmissionBody,
  CreateSurveySubmissionResponse,
  GetSurveySubmissionResponse,
  GetSurveySubmissionsResponse,
  GetSurveyUrlResponse,
  GetTotalSurveySubmissionsResponse,
} from '@/app/http/surveys/submissions/surveys.dtos';
import { EnqueueEmailUseCase } from '@/app/queue/use-cases/enqueue-email.use-case';
import { EnqueueWhatsAppUseCase } from '@/app/queue/use-cases/enqueue-whatsapp.use-case';
import { EnvService } from '@/env/env.service';

import { ApiClient, createApiClient } from '../config/api-client';
import { createAdmin, createMember, createPatient } from '../config/helpers';
import { getTestApp } from '../config/setup-e2e';
import { createDocument } from '../helpers/documents';
import {
  createSurveySubmission,
  getSurveySubmissionById,
} from '../helpers/surveys-submissions';

describe('Survey Submissions (e2e)', () => {
  let app: INestApplication;
  let api: ApiClient;
  let headers: Record<string, string>;

  beforeAll(() => {
    app = getTestApp();
    api = createApiClient(app);
    headers = { 'x-dashboard-key': app.get(EnvService).get('DASHBOARD_KEY') };
  });

  describe('POST /survey-submissions', () => {
    const createBody: CreateSurveySubmissionBody = {
      name: 'Test User',
      email: 'test@example.com',
      phone: '11999999999',
      mimeType: 'application/pdf',
      fileSize: 1024,
      fillingMethod: 'self',
    };

    it('creates survey submission', async () => {
      const res = await api.post<
        CreateSurveySubmissionResponse,
        CreateSurveySubmissionBody
      >('/survey-submissions', createBody, { headers });

      expect(res.status).toBe(201);
      expect(res.body.success).toBe(true);
      expect(res.body.data.submissionId).toBeDefined();
      expect(res.body.data.url).toBeDefined();
      expect(res.body.data.fields).toBeDefined();
    });

    it('cannot create survey submission with email already registered', async () => {
      const { member } = await createMember();

      const res = await api.post(
        '/survey-submissions',
        { ...createBody, email: member.email },
        { headers },
      );

      expect(res.status).toBe(409);
      expect(res.body.success).toBe(false);
      expect(res.body.message).toBe(
        'Já existe uma conta cadastrada com este e-mail.',
      );
    });

    it('cannot create survey submission with phone already registered', async () => {
      const { patient } = await createPatient({ phone: '11999998888' });

      const res = await api.post(
        '/survey-submissions',
        {
          ...createBody,
          email: 'another@example.com',
          phone: patient.phone,
        },
        { headers },
      );

      expect(res.status).toBe(409);
      expect(res.body.success).toBe(false);
      expect(res.body.message).toBe(
        'Já existe uma conta cadastrada com este telefone.',
      );
    });

    it('cannot create survey submission when "fileSize" exceeds limit', async () => {
      const res = await api.post(
        '/survey-submissions',
        { ...createBody, fileSize: 7000000 },
        { headers },
      );

      expect(res.status).toBe(400);
      expect(res.body.success).toBe(false);
      expect(res.body.message).toBe('Os dados enviados são inválidos.');
    });

    it('cannot create survey submission when "mimeType" is invalid', async () => {
      const res = await api.post(
        '/survey-submissions',
        { ...createBody, mimeType: 'application/zip' },
        { headers },
      );

      expect(res.status).toBe(400);
      expect(res.body.success).toBe(false);
      expect(res.body.message).toBe('Os dados enviados são inválidos.');
    });

    it('cannot create survey submission when missing required fields', async () => {
      const res = await api.post(
        '/survey-submissions',
        { name: 'Test User' },
        { headers },
      );

      expect(res.status).toBe(400);
      expect(res.body.success).toBe(false);
      expect(res.body.message).toBe('Os dados enviados são inválidos.');
    });
  });

  describe('POST /survey-submissions/:id/confirm-upload', () => {
    it('confirms upload and updates status to "pending_review"', async () => {
      const { patient } = await createPatient();
      const submission = await createSurveySubmission({
        status: 'pending_document',
        patient,
      });

      await createDocument({ user: patient, submission });

      const res = await api.post(
        `/survey-submissions/${submission.id}/confirm-upload`,
        undefined,
        { headers },
      );

      expect(res.status).toBe(200);
      expect(res.body.success).toBe(true);
      expect(res.body.message).toBe('Documento confirmado com sucesso.');

      const updated = await getSurveySubmissionById(submission.id);
      expect(updated?.status).toBe('pending_review');
    });

    it('returns 404 for non-existent ID', async () => {
      const res = await api.post(
        '/survey-submissions/01900000-0000-7000-8000-000000000000/confirm-upload',
        undefined,
        { headers },
      );

      expect(res.status).toBe(404);
      expect(res.body.success).toBe(false);
      expect(res.body.message).toBe('Catalogação não encontrada.');
    });
  });

  describe('GET /survey-submissions', () => {
    it('paginates submissions properly', async () => {
      const { cookies } = await createMember({
        login: true,
        features: ['read:survey:others'],
      });

      const totalSubmissions = 15;
      for (let i = 0; i < totalSubmissions; i++) {
        const { patient } = await createPatient();
        await createSurveySubmission({ patient });
      }

      const firstPage = await api.get<GetSurveySubmissionsResponse>(
        '/survey-submissions',
        { page: 1, perPage: 10 },
        { cookies },
      );

      expect(firstPage.status).toBe(200);
      expect(firstPage.body.data.submissions).toHaveLength(10);
      expect(firstPage.body.data.total).toBe(totalSubmissions);

      const secondPage = await api.get<GetSurveySubmissionsResponse>(
        '/survey-submissions',
        { page: 2, perPage: 10 },
        { cookies },
      );

      expect(secondPage.status).toBe(200);
      expect(secondPage.body.data.submissions).toHaveLength(5);
      expect(secondPage.body.data.total).toBe(totalSubmissions);
    });

    it('filters by status', async () => {
      const { cookies } = await createAdmin({ login: true });

      const { patient: patientA } = await createPatient();
      await createSurveySubmission({
        status: 'pending_review',
        patient: patientA,
      });

      const { patient: patientB } = await createPatient();
      await createSurveySubmission({ status: 'approved', patient: patientB });

      const res = await api.get<GetSurveySubmissionsResponse>(
        '/survey-submissions',
        { page: 1, perPage: 10, status: 'approved' },
        { cookies },
      );

      expect(res.status).toBe(200);
      expect(res.body.data.submissions).toHaveLength(1);
      expect(res.body.data.total).toBe(1);
      expect(res.body.data.submissions[0].status).toBe('approved');
    });

    it('filters by date range', async () => {
      const { cookies } = await createAdmin({ login: true });

      const { patient } = await createPatient();
      await createSurveySubmission({ status: 'pending_review', patient });

      const startDate = new Date();
      startDate.setDate(startDate.getDate() - 1);
      const endDate = new Date();
      endDate.setDate(endDate.getDate() + 1);

      const res = await api.get<GetSurveySubmissionsResponse>(
        '/survey-submissions',
        { page: 1, perPage: 10, startDate: startDate, endDate: endDate },
        { cookies },
      );

      expect(res.status).toBe(200);
      expect(res.body.data.total).toBe(1);
    });

    it('filters by search', async () => {
      const { cookies } = await createAdmin({ login: true });

      const { patient: patientA } = await createPatient({
        name: 'Searchable Name',
        email: 'searchable@example.com',
      });
      const { patient: patientB } = await createPatient({
        name: 'Other Patient',
        email: 'other@example.com',
      });

      await createSurveySubmission({ patient: patientA });
      await createSurveySubmission({ patient: patientB });

      const res = await api.get<GetSurveySubmissionsResponse>(
        '/survey-submissions',
        { page: 1, perPage: 10, search: 'searc' },
        { cookies },
      );

      expect(res.status).toBe(200);
      expect(res.body.data.submissions).toHaveLength(1);
      expect(res.body.data.submissions[0].patient.name).toBe('Searchable Name');
      expect(res.body.data.total).toBe(1);
    });

    it('blocks user without "read:survey:others" feature', async () => {
      const { cookies } = await createMember({ login: true });

      const res = await api.get(
        '/survey-submissions',
        { page: 1, perPage: 10 },
        { cookies },
      );

      expect(res.status).toBe(403);
      expect(res.body.success).toBe(false);
      expect(res.body.message).toBe(
        'Você não tem permissão para executar esta ação.',
      );
    });
  });

  describe('GET /survey-submissions/total', () => {
    it('returns total count', async () => {
      const { cookies } = await createMember({
        login: true,
        features: ['read:survey:others'],
      });
      const { patient: patientA } = await createPatient();
      const { patient: patientB } = await createPatient();

      await createSurveySubmission({
        status: 'pending_review',
        patient: patientA,
      });
      await createSurveySubmission({ status: 'approved', patient: patientB });

      const res = await api.get<GetTotalSurveySubmissionsResponse>(
        '/survey-submissions/total',
        undefined,
        { cookies },
      );

      expect(res.status).toBe(200);
      expect(res.body.success).toBe(true);
      expect(res.body.data.total).toBe(2);
    });

    it('filters by status', async () => {
      const { cookies } = await createAdmin({ login: true });
      const { patient: patientA } = await createPatient();
      const { patient: patientB } = await createPatient();

      await createSurveySubmission({
        status: 'pending_review',
        patient: patientA,
      });
      await createSurveySubmission({ status: 'approved', patient: patientB });

      const res = await api.get<GetTotalSurveySubmissionsResponse>(
        '/survey-submissions/total',
        { status: 'pending_review' },
        { cookies },
      );

      expect(res.status).toBe(200);
      expect(res.body.data.total).toBe(1);
    });

    it('blocks user without "read:survey:others" feature', async () => {
      const { cookies } = await createMember({ login: true, features: [] });

      const res = await api.get('/survey-submissions/total', undefined, {
        cookies,
      });

      expect(res.status).toBe(403);
      expect(res.body.success).toBe(false);
      expect(res.body.message).toBe(
        'Você não tem permissão para executar esta ação.',
      );
    });
  });

  describe('GET /survey-submissions/:id', () => {
    it('returns submission details', async () => {
      const { cookies } = await createMember({
        login: true,
        features: ['read:survey:others'],
      });

      const { patient } = await createPatient();
      const submission = await createSurveySubmission({ patient });

      const res = await api.get<GetSurveySubmissionResponse>(
        `/survey-submissions/${submission.id}`,
        undefined,
        { cookies },
      );

      expect(res.status).toBe(200);
      expect(res.body.success).toBe(true);
      expect(res.body.data.id).toBe(submission.id);
      expect(res.body.data.patient.name).toBe(patient.name);
      expect(res.body.data.patient.email).toBe(patient.email);
      expect(res.body.data.status).toBe(submission.status);
    });

    it('blocks user without "read:survey" or "read:survey:others" feature', async () => {
      const { cookies } = await createMember({ login: true, features: [] });

      const { patient } = await createPatient();
      const submission = await createSurveySubmission({ patient });

      const res = await api.get(
        `/survey-submissions/${submission.id}`,
        undefined,
        { cookies },
      );

      expect(res.status).toBe(403);
      expect(res.body.success).toBe(false);
      expect(res.body.message).toBe(
        'Você não tem permissão para executar esta ação.',
      );
    });

    it('returns 404 for non-existent ID', async () => {
      const { cookies } = await createAdmin({ login: true });

      const res = await api.get(
        '/survey-submissions/01900000-0000-7000-8000-000000000000',
        undefined,
        { cookies },
      );

      expect(res.status).toBe(404);
      expect(res.body.success).toBe(false);
      expect(res.body.message).toBe('Submissão de catalogação não encontrada.');
    });
  });

  describe('GET /survey-submissions/:id/survey-url', () => {
    it('returns survey URL for approved submission', async () => {
      const { cookies } = await createMember({
        login: true,
        features: ['review:survey'],
      });

      const { patient } = await createPatient();
      const submission = await createSurveySubmission({
        status: 'approved',
        surveyToken: '01900000-0000-7000-8000-000000000001',
        patient,
      });

      const res = await api.get<GetSurveyUrlResponse>(
        `/survey-submissions/${submission.id}/survey-url`,
        undefined,
        { cookies },
      );

      expect(res.status).toBe(200);
      expect(res.body.success).toBe(true);
      expect(res.body.data.url).toContain(
        '/catalogacao/voce?token=01900000-0000-7000-8000-000000000001',
      );
    });

    it('returns 400 for non-approved submission', async () => {
      const { cookies } = await createAdmin({ login: true });

      const { patient } = await createPatient();
      const submission = await createSurveySubmission({
        status: 'pending_review',
        patient,
      });

      const res = await api.get(
        `/survey-submissions/${submission.id}/survey-url`,
        undefined,
        { cookies },
      );

      expect(res.status).toBe(400);
      expect(res.body.success).toBe(false);
      expect(res.body.message).toBe('A submissão ainda não foi aprovada.');
    });

    it('blocks user without "review:survey" feature', async () => {
      const { cookies } = await createMember({ login: true, features: [] });

      const res = await api.get(
        '/survey-submissions/01900000-0000-7000-8000-000000000000/survey-url',
        undefined,
        { cookies },
      );

      expect(res.status).toBe(403);
      expect(res.body.success).toBe(false);
      expect(res.body.message).toBe(
        'Você não tem permissão para executar esta ação.',
      );
    });

    it('returns 404 for non-existent ID', async () => {
      const { cookies } = await createAdmin({ login: true });

      const res = await api.get(
        '/survey-submissions/01900000-0000-7000-8000-000000000000/survey-url',
        undefined,
        { cookies },
      );

      expect(res.status).toBe(404);
      expect(res.body.success).toBe(false);
      expect(res.body.message).toBe('Submissão de catalogação não encontrada.');
    });
  });

  describe('PATCH /survey-submissions/:id/approve', () => {
    it('approves submission and sends email with token', async () => {
      const { cookies } = await createMember({
        login: true,
        features: ['review:survey'],
      });

      const { patient } = await createPatient();
      const submission = await createSurveySubmission({
        status: 'pending_review',
        patient,
      });

      const enqueueEmailUseCase = app.get(EnqueueEmailUseCase);
      const mailSpy = jest.spyOn(enqueueEmailUseCase, 'execute');
      const enqueueWhatsAppUseCase = app.get(EnqueueWhatsAppUseCase);
      const whatsAppSpy = jest.spyOn(enqueueWhatsAppUseCase, 'execute');

      const res = await api.patch(
        `/survey-submissions/${submission.id}/approve`,
        undefined,
        { cookies },
      );

      expect(res.status).toBe(200);
      expect(res.body.success).toBe(true);

      const updated = await getSurveySubmissionById(submission.id);

      expect(updated?.status).toBe('approved');
      expect(updated?.surveyToken).toBeDefined();
      expect(res.body).not.toHaveProperty('surveyToken');
      expect(res.body).not.toHaveProperty('data.surveyToken');

      expect(mailSpy).toHaveBeenCalledWith(
        expect.objectContaining({
          template: 'completeSurvey',
          to: patient.email,
          completeSurveyUrl: expect.stringContaining(
            `/catalogacao/voce?token=${updated?.surveyToken}`,
          ),
          userId: patient.id,
        }),
      );
      expect(whatsAppSpy).toHaveBeenCalledWith(
        expect.objectContaining({
          template: 'completeSurvey',
          to: `+55${patient.phone}`,
          name: patient.name,
          token: updated?.surveyToken,
          userId: patient.id,
        }),
      );

      mailSpy.mockRestore();
      whatsAppSpy.mockRestore();
    });

    it('cannot approve submission when status it not "pending_review"', async () => {
      const { cookies } = await createAdmin({ login: true });

      const { patient } = await createPatient();
      const submission = await createSurveySubmission({
        status: 'approved',
        patient,
      });

      const res = await api.patch(
        `/survey-submissions/${submission.id}/approve`,
        undefined,
        { cookies },
      );

      expect(res.status).toBe(400);
      expect(res.body.success).toBe(false);
      expect(res.body.message).toBe(
        'Somente submissões pendentes podem ser aprovadas.',
      );
    });

    it('blocks user without "review:survey" feature', async () => {
      const { cookies } = await createMember({ login: true, features: [] });

      const res = await api.patch(
        '/survey-submissions/01900000-0000-7000-8000-000000000000/approve',
        undefined,
        { cookies },
      );

      expect(res.status).toBe(403);
      expect(res.body.success).toBe(false);
      expect(res.body.message).toBe(
        'Você não tem permissão para executar esta ação.',
      );
    });

    it('returns 404 for non-existent ID', async () => {
      const { cookies } = await createAdmin({ login: true });

      const res = await api.patch(
        '/survey-submissions/01900000-0000-7000-8000-000000000000/approve',
        undefined,
        { cookies },
      );

      expect(res.status).toBe(404);
      expect(res.body.success).toBe(false);
      expect(res.body.message).toBe('Submissão de catalogação não encontrada.');
    });
  });

  describe('PATCH /survey-submissions/:id/decline', () => {
    it('declines submission with reason', async () => {
      const { cookies } = await createMember({
        login: true,
        features: ['review:survey'],
      });

      const { patient } = await createPatient();
      const submission = await createSurveySubmission({
        status: 'pending_review',
        patient,
      });

      const enqueueEmailUseCase = app.get(EnqueueEmailUseCase);
      const mailSpy = jest.spyOn(enqueueEmailUseCase, 'execute');
      const enqueueWhatsAppUseCase = app.get(EnqueueWhatsAppUseCase);
      const whatsAppSpy = jest.spyOn(enqueueWhatsAppUseCase, 'execute');

      const res = await api.patch(
        `/survey-submissions/${submission.id}/decline`,
        { reason: 'Documento inválido' },
        { cookies },
      );

      expect(res.status).toBe(200);
      expect(res.body.success).toBe(true);

      const updated = await getSurveySubmissionById(submission.id);

      expect(updated?.status).toBe('declined');
      expect(updated?.reason).toBe('Documento inválido');
      expect(mailSpy).toHaveBeenCalledWith(
        expect.objectContaining({
          template: 'declineSurvey',
          to: patient.email,
          reason: 'Documento inválido',
          userId: patient.id,
        }),
      );
      expect(whatsAppSpy).toHaveBeenCalledWith(
        expect.objectContaining({
          template: 'declineSurvey',
          to: `+55${patient.phone}`,
          name: patient.name,
          reason: 'Documento inválido',
          userId: patient.id,
        }),
      );

      mailSpy.mockRestore();
      whatsAppSpy.mockRestore();
    });

    it('must provide a reason', async () => {
      const { cookies } = await createAdmin({ login: true });

      const res = await api.patch(
        '/survey-submissions/01900000-0000-7000-8000-000000000000/decline',
        {},
        { cookies },
      );

      expect(res.status).toBe(400);
      expect(res.body.success).toBe(false);
      expect(res.body.message).toBe('Os dados enviados são inválidos.');
    });

    it('cannot decline submission when status is not "pending_review"', async () => {
      const { cookies } = await createAdmin({ login: true });

      const { patient } = await createPatient();
      const submission = await createSurveySubmission({
        status: 'approved',
        patient,
      });

      const res = await api.patch(
        `/survey-submissions/${submission.id}/decline`,
        { reason: 'Documento inválido' },
        { cookies },
      );

      expect(res.status).toBe(400);
      expect(res.body.success).toBe(false);
      expect(res.body.message).toBe(
        'Somente submissões pendentes podem ser recusadas.',
      );
    });

    it('blocks user without "review:survey" feature', async () => {
      const { cookies } = await createMember({ login: true, features: [] });

      const res = await api.patch(
        '/survey-submissions/01900000-0000-7000-8000-000000000000/decline',
        { reason: 'Documento invalido' },
        { cookies },
      );

      expect(res.status).toBe(403);
      expect(res.body.success).toBe(false);
      expect(res.body.message).toBe(
        'Você não tem permissão para executar esta ação.',
      );
    });

    it('returns 404 for non-existent ID', async () => {
      const { cookies } = await createAdmin({ login: true });

      const res = await api.patch(
        '/survey-submissions/01900000-0000-7000-8000-000000000000/decline',
        { reason: 'Documento inválido' },
        { cookies },
      );

      expect(res.status).toBe(404);
      expect(res.body.success).toBe(false);
      expect(res.body.message).toBe('Submissão de catalogação não encontrada.');
    });
  });
});
