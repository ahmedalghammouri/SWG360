import { Injectable, Logger } from '@nestjs/common';
import { OnEvent } from '@nestjs/event-emitter';
import { NotificationCategory, NotificationSeverity, NotificationType, UserRole } from '@prisma/client';

import { NotificationsService } from './notifications.service';

/** Payload every SWG360 workflow event carries. */
export interface SwgEvent {
  factoryId: string | null;
  title: string;
  message: string;
  link?: string;
  data?: Record<string, unknown>;
  /** Extra people to tell, on top of the roles below (e.g. the operator who scanned). */
  userIds?: string[];
  /** Extra roles to tell for this one event, e.g. the role a routing operation names in notifyOnComplete. */
  roles?: string[];
}

interface Route {
  type: NotificationType;
  category: NotificationCategory;
  severity: NotificationSeverity;
  roles: UserRole[];
}

const R = UserRole;
const T = NotificationType;
const S = NotificationSeverity;

/**
 * Who hears about what, by default. A NotificationRule configured for the same
 * event in the UI replaces the default route (rules carry escalation too).
 */
export const EVENT_ROUTES: Record<string, Route> = {
  'swg.order.released':      { type: T.PRODUCTION, category: 'PRODUCTION', severity: S.SUCCESS, roles: [R.PRODUCTION_MANAGER, R.PLANNER, R.PRODUCTION_SUPERVISOR, R.STOREKEEPER] },
  'swg.order.blocked':       { type: T.PRODUCTION, category: 'PRODUCTION', severity: S.WARNING, roles: [R.PRODUCTION_MANAGER, R.PLANNER] },
  'swg.scan.rejected':       { type: T.QUALITY, category: 'QUALITY', severity: S.WARNING, roles: [R.PRODUCTION_SUPERVISOR, R.QC_INSPECTOR] },
  'swg.torque.failed':       { type: T.QUALITY, category: 'QUALITY', severity: S.WARNING, roles: [R.PRODUCTION_SUPERVISOR, R.QC_INSPECTOR] },
  'swg.holdpoint.waiting':   { type: T.QUALITY, category: 'QUALITY', severity: S.INFO, roles: [R.QC_INSPECTOR] },
  'swg.ncr.opened':          { type: T.QUALITY, category: 'QUALITY', severity: S.ERROR, roles: [R.QUALITY_MANAGER, R.QC_INSPECTOR, R.PRODUCTION_SUPERVISOR] },
  'swg.ncr.closed':          { type: T.QUALITY, category: 'QUALITY', severity: S.SUCCESS, roles: [R.QUALITY_MANAGER, R.PRODUCTION_SUPERVISOR] },
  'swg.hold.placed':         { type: T.QUALITY, category: 'QUALITY', severity: S.WARNING, roles: [R.PRODUCTION_MANAGER, R.QUALITY_MANAGER, R.PLANNER] },
  'swg.hold.released':       { type: T.QUALITY, category: 'QUALITY', severity: S.SUCCESS, roles: [R.PRODUCTION_SUPERVISOR, R.PLANNER] },
  'swg.test.failed':         { type: T.TEST, category: 'TEST', severity: S.ERROR, roles: [R.TEST_ENGINEER, R.QUALITY_MANAGER, R.PRODUCTION_SUPERVISOR] },
  'swg.test.passed':         { type: T.TEST, category: 'TEST', severity: S.SUCCESS, roles: [R.TEST_ENGINEER, R.QUALITY_MANAGER, R.PLANNER] },
  'swg.andon.raised':        { type: T.PRODUCTION, category: 'PRODUCTION', severity: S.WARNING, roles: [R.PRODUCTION_SUPERVISOR] },
  'swg.material.shortage':   { type: T.MATERIALS, category: 'MATERIALS', severity: S.WARNING, roles: [R.STOREKEEPER, R.PLANNER] },
  'swg.safety.alert':        { type: T.SAFETY, category: 'SAFETY', severity: S.CRITICAL, roles: [R.HSE_OFFICER, R.PRODUCTION_SUPERVISOR] },
  'swg.permit.requested':    { type: T.SAFETY, category: 'SAFETY', severity: S.INFO, roles: [R.HSE_OFFICER] },
  'swg.permit.active':       { type: T.SAFETY, category: 'SAFETY', severity: S.INFO, roles: [R.TEST_ENGINEER, R.HSE_OFFICER] },
  'swg.dossier.released':    { type: T.QUALITY, category: 'QUALITY', severity: S.SUCCESS, roles: [R.LOGISTICS, R.PLANNER] },
  'swg.shipment.dispatched': { type: T.PRODUCTION, category: 'PRODUCTION', severity: S.SUCCESS, roles: [R.PLANNER, R.LOGISTICS] },
  'swg.integration.failed':  { type: T.SYSTEM, category: 'SYSTEM', severity: S.ERROR, roles: [R.FACTORY_ADMIN] },
  'swg.ecn.approved':        { type: T.ENGINEERING, category: 'ENGINEERING', severity: S.WARNING, roles: [R.PRODUCTION_MANAGER, R.PLANNER, R.DESIGN_ENGINEER] },
  'swg.ecn.raised':          { type: T.ENGINEERING, category: 'ENGINEERING', severity: S.INFO, roles: [R.DESIGN_ENGINEER, R.PRODUCTION_MANAGER, R.PLANNER] },
  'swg.ecn.implemented':     { type: T.ENGINEERING, category: 'ENGINEERING', severity: S.SUCCESS, roles: [R.PRODUCTION_MANAGER, R.PLANNER, R.PRODUCTION_SUPERVISOR, R.DEPARTMENT_LEADER, R.DESIGN_ENGINEER] },
  'swg.ecn.cancelled':       { type: T.ENGINEERING, category: 'ENGINEERING', severity: S.INFO, roles: [R.PRODUCTION_MANAGER, R.PLANNER, R.PRODUCTION_SUPERVISOR, R.DESIGN_ENGINEER] },
  'swg.tq.raised':           { type: T.ENGINEERING, category: 'ENGINEERING', severity: S.INFO, roles: [R.DESIGN_ENGINEER] },
  'swg.vision.finding':      { type: T.QUALITY, category: 'QUALITY', severity: S.WARNING, roles: [R.QC_INSPECTOR] },
  // ── Client flow (client requirement pack): preparation, approvals, copper, IQI, FAT rounds, shipping, SOR §14 alerts
  'swg.erp.received':        { type: T.PRODUCTION, category: 'PRODUCTION', severity: S.INFO, roles: [R.MASTER_PLANNER, R.PLANNER, R.PRODUCTION_SUPERVISOR] },
  'swg.package.incomplete':  { type: T.ENGINEERING, category: 'ENGINEERING', severity: S.WARNING, roles: [R.DESIGN_ENGINEER, R.MASTER_PLANNER, R.PLANNER] },
  'swg.package.ready':       { type: T.PRODUCTION, category: 'PRODUCTION', severity: S.INFO, roles: [R.PRODUCTION_SUPERVISOR] },
  'swg.package.correction':  { type: T.ENGINEERING, category: 'ENGINEERING', severity: S.WARNING, roles: [R.DESIGN_ENGINEER, R.MASTER_PLANNER] },
  'swg.material.requested':  { type: T.MATERIALS, category: 'MATERIALS', severity: S.INFO, roles: [R.STOREKEEPER, R.WAREHOUSE_COORDINATOR] },
  'swg.material.ready':      { type: T.MATERIALS, category: 'MATERIALS', severity: S.SUCCESS, roles: [R.PRODUCTION_SUPERVISOR, R.MASTER_PLANNER] },
  'swg.shortage.critical':   { type: T.MATERIALS, category: 'MATERIALS', severity: S.ERROR, roles: [R.MATERIAL_PLANNER, R.MASTER_PLANNER, R.PRODUCTION_MANAGER] },
  'swg.readiness.blocked':   { type: T.PRODUCTION, category: 'PRODUCTION', severity: S.WARNING, roles: [R.MASTER_PLANNER, R.PRODUCTION_SUPERVISOR] },
  'swg.material.exchanged':  { type: T.MATERIALS, category: 'MATERIALS', severity: S.INFO, roles: [R.MATERIAL_PLANNER, R.STOREKEEPER] },
  'swg.precheck.missing':    { type: T.PRODUCTION, category: 'PRODUCTION', severity: S.INFO, roles: [R.DEPARTMENT_LEADER] },
  'swg.tool.invalid':        { type: T.QUALITY, category: 'QUALITY', severity: S.WARNING, roles: [R.QUALITY_SUPERVISOR, R.PRODUCTION_SUPERVISOR, R.DEPARTMENT_LEADER] },
  'swg.approval.pending':    { type: T.PRODUCTION, category: 'PRODUCTION', severity: S.INFO, roles: [R.DEPARTMENT_LEADER, R.PRODUCTION_SUPERVISOR] },
  'swg.stage.completed':     { type: T.PRODUCTION, category: 'PRODUCTION', severity: S.SUCCESS, roles: [R.DEPARTMENT_LEADER, R.PRODUCTION_SUPERVISOR, R.PLANNER] },
  'swg.stage.released':      { type: T.PRODUCTION, category: 'PRODUCTION', severity: S.SUCCESS, roles: [R.DEPARTMENT_LEADER, R.PRODUCTION_SUPERVISOR, R.PLANNER] },
  'swg.stage.rejected':      { type: T.PRODUCTION, category: 'PRODUCTION', severity: S.WARNING, roles: [R.DEPARTMENT_LEADER, R.PRODUCTION_SUPERVISOR] },
  'swg.ct.failed':           { type: T.QUALITY, category: 'QUALITY', severity: S.WARNING, roles: [R.PRODUCTION_SUPERVISOR, R.QUALITY_SUPERVISOR] },
  'swg.nameplate.failed':    { type: T.QUALITY, category: 'QUALITY', severity: S.WARNING, roles: [R.QUALITY_ENGINEER, R.DESIGN_ENGINEER] },
  'swg.wiring.failed':       { type: T.QUALITY, category: 'QUALITY', severity: S.WARNING, roles: [R.DEPARTMENT_LEADER, R.QC_INSPECTOR] },
  'swg.snag.raised':         { type: T.PRODUCTION, category: 'PRODUCTION', severity: S.WARNING, roles: [R.DEPARTMENT_LEADER, R.PRODUCTION_SUPERVISOR] },
  'swg.handover.created':    { type: T.PRODUCTION, category: 'PRODUCTION', severity: S.INFO, roles: [R.DEPARTMENT_LEADER, R.PRODUCTION_SUPERVISOR] },
  'swg.iqi.blocked':         { type: T.QUALITY, category: 'QUALITY', severity: S.WARNING, roles: [R.QUALITY_SUPERVISOR, R.PRODUCTION_SUPERVISOR] },
  'swg.iqi.decided':         { type: T.QUALITY, category: 'QUALITY', severity: S.INFO, roles: [R.QUALITY_SUPERVISOR] },
  'swg.iqi.approved':        { type: T.QUALITY, category: 'QUALITY', severity: S.SUCCESS, roles: [R.TEST_ENGINEER, R.QUALITY_ENGINEER, R.PLANNER, R.PRODUCTION_MANAGER] },
  'swg.fat.scheduled':       { type: T.TEST, category: 'TEST', severity: S.INFO, roles: [R.TEST_ENGINEER, R.QUALITY_ENGINEER, R.QUALITY_MANAGER, R.PRODUCTION_MANAGER] },
  'swg.fat.finding':         { type: T.TEST, category: 'TEST', severity: S.WARNING, roles: [R.PRODUCTION_SUPERVISOR, R.DEPARTMENT_LEADER, R.QUALITY_ENGINEER] },
  'swg.packing.issue':       { type: T.QUALITY, category: 'QUALITY', severity: S.WARNING, roles: [R.QUALITY_SUPERVISOR, R.WAREHOUSE_COORDINATOR] },
  'swg.shipping.ready':      { type: T.PRODUCTION, category: 'PRODUCTION', severity: S.SUCCESS, roles: [R.LOGISTICS, R.PLANNER, R.PRODUCTION_MANAGER] },
  'swg.record.archived':     { type: T.QUALITY, category: 'QUALITY', severity: S.SUCCESS, roles: [R.QUALITY_MANAGER, R.PLANNER] },
  'swg.copper.received':     { type: T.PRODUCTION, category: 'PRODUCTION', severity: S.INFO, roles: [R.PRODUCTION_SUPERVISOR, R.MATERIAL_PLANNER] },
  'swg.return.requested':    { type: T.QUALITY, category: 'QUALITY', severity: S.INFO, roles: [R.QC_INSPECTOR, R.QUALITY_SUPERVISOR] },
  'swg.tags.printed':        { type: T.MATERIALS, category: 'MATERIALS', severity: S.INFO, roles: [R.STOREKEEPER, R.WAREHOUSE_COORDINATOR] },
  'swg.copper.transferred':  { type: T.PRODUCTION, category: 'PRODUCTION', severity: S.SUCCESS, roles: [R.PRODUCTION_SUPERVISOR, R.DEPARTMENT_LEADER] },
  'swg.outsourcing.shortage':{ type: T.MATERIALS, category: 'MATERIALS', severity: S.WARNING, roles: [R.PRODUCTION_SUPERVISOR, R.MATERIAL_PLANNER] },
  'swg.scrap.requested':     { type: T.PRODUCTION, category: 'PRODUCTION', severity: S.INFO, roles: [R.PRODUCTION_MANAGER] },
  'swg.waste.requested':     { type: T.SAFETY, category: 'SAFETY', severity: S.INFO, roles: [R.HSE_OFFICER] },
  'swg.machine.breakdown':   { type: T.ALARM, category: 'ALARM', severity: S.ERROR, roles: [R.PRODUCTION_SUPERVISOR, R.DEPARTMENT_LEADER, R.PRODUCTION_MANAGER] },
  'swg.downtime.started':    { type: T.ALARM, category: 'ALARM', severity: S.WARNING, roles: [R.DEPARTMENT_LEADER] },
  'swg.downtime.long':       { type: T.ALARM, category: 'ALARM', severity: S.ERROR, roles: [R.PRODUCTION_MANAGER, R.PRODUCTION_SUPERVISOR] },
  'swg.order.overdue':       { type: T.PRODUCTION, category: 'PRODUCTION', severity: S.WARNING, roles: [R.PRODUCTION_MANAGER, R.MASTER_PLANNER, R.PLANNER] },
  'swg.calibration.due':     { type: T.QUALITY, category: 'QUALITY', severity: S.WARNING, roles: [R.QUALITY_SUPERVISOR, R.QUALITY_ENGINEER] },
  'swg.calibration.expired': { type: T.QUALITY, category: 'QUALITY', severity: S.ERROR, roles: [R.QUALITY_SUPERVISOR, R.PRODUCTION_SUPERVISOR] },
  'swg.pm.due':              { type: T.ALARM, category: 'ALARM', severity: S.WARNING, roles: [R.PRODUCTION_SUPERVISOR, R.DEPARTMENT_LEADER] },
  'swg.andon.escalated':     { type: T.ALARM, category: 'ALARM', severity: S.ERROR, roles: [R.PRODUCTION_MANAGER, R.PRODUCTION_SUPERVISOR] },
  'swg.op.delayed':          { type: T.PRODUCTION, category: 'PRODUCTION', severity: S.WARNING, roles: [R.DEPARTMENT_LEADER, R.PRODUCTION_SUPERVISOR] },
  'swg.scrap.excessive':     { type: T.QUALITY, category: 'QUALITY', severity: S.WARNING, roles: [R.PRODUCTION_MANAGER, R.QUALITY_MANAGER] },
  'swg.kpi.threshold':       { type: T.PRODUCTION, category: 'PRODUCTION', severity: S.WARNING, roles: [R.MANAGEMENT, R.PLANT_MANAGER, R.PRODUCTION_MANAGER, R.QUALITY_MANAGER] },
  'swg.ctq.failed':          { type: T.QUALITY, category: 'QUALITY', severity: S.WARNING, roles: [R.PRODUCTION_SUPERVISOR, R.QUALITY_SUPERVISOR, R.QC_INSPECTOR, R.DEPARTMENT_LEADER] },
  'swg.inspection.failed':   { type: T.QUALITY, category: 'QUALITY', severity: S.ERROR, roles: [R.QUALITY_SUPERVISOR, R.QUALITY_MANAGER, R.PRODUCTION_SUPERVISOR] },
  'swg.rework.required':     { type: T.PRODUCTION, category: 'PRODUCTION', severity: S.WARNING, roles: [R.PRODUCTION_SUPERVISOR, R.DEPARTMENT_LEADER, R.PLANNER, R.DESIGN_ENGINEER] },
  'swg.order.latestart':     { type: T.PRODUCTION, category: 'PRODUCTION', severity: S.WARNING, roles: [R.PRODUCTION_MANAGER, R.MASTER_PLANNER, R.PRODUCTION_SUPERVISOR] },
  // planning board: a job entered by hand, and what a planner does to an order
  'swg.job.created':         { type: T.PRODUCTION, category: 'PRODUCTION', severity: S.INFO, roles: [R.MASTER_PLANNER, R.PLANNER, R.PRODUCTION_SUPERVISOR, R.DESIGN_ENGINEER] },
  'swg.order.replanned':     { type: T.PRODUCTION, category: 'PRODUCTION', severity: S.INFO, roles: [R.PRODUCTION_MANAGER, R.MASTER_PLANNER, R.PLANNER, R.PRODUCTION_SUPERVISOR] },
  'swg.order.held':          { type: T.PRODUCTION, category: 'PRODUCTION', severity: S.WARNING, roles: [R.PRODUCTION_MANAGER, R.MASTER_PLANNER, R.PLANNER, R.PRODUCTION_SUPERVISOR] },
  'swg.order.resumed':       { type: T.PRODUCTION, category: 'PRODUCTION', severity: S.SUCCESS, roles: [R.PRODUCTION_MANAGER, R.MASTER_PLANNER, R.PLANNER, R.PRODUCTION_SUPERVISOR] },
  'swg.order.cancelled':     { type: T.PRODUCTION, category: 'PRODUCTION', severity: S.WARNING, roles: [R.PRODUCTION_MANAGER, R.MASTER_PLANNER, R.PLANNER] },
  // quality control centre: CAPA opened, an action given to somebody (userIds), CAPA closed
  'swg.capa.opened':         { type: T.QUALITY, category: 'QUALITY', severity: S.INFO, roles: [R.QUALITY_MANAGER, R.QUALITY_ENGINEER] },
  'swg.capa.action':         { type: T.QUALITY, category: 'QUALITY', severity: S.INFO, roles: [] },
  'swg.capa.closed':         { type: T.QUALITY, category: 'QUALITY', severity: S.SUCCESS, roles: [R.QUALITY_MANAGER, R.QUALITY_ENGINEER] },

};

/**
 * Bridges SWG360 workflow events into persisted, per-user notifications that
 * the WebSocket gateway pushes live. Custom NotificationRules for an event take
 * precedence over the default route.
 */
@Injectable()
export class NotificationsListener {
  private readonly logger = new Logger(NotificationsListener.name);
  private readonly OPS: UserRole[] = [R.FACTORY_ADMIN, R.PLANT_MANAGER];

  constructor(private readonly notifications: NotificationsService) {}

  /**
   * "Forgot password": the link goes to the person's own mailbox. Without a mail
   * server nothing is sent; the sign-in page then points people to their
   * administrator instead (see /setup/status).
   */
  @OnEvent('auth.password-reset.requested')
  async passwordReset(payload: { email: string; resetToken: string; resetUrl: string }) {
    try {
      await this.notifications.sendPasswordResetEmail(payload.email, payload.resetToken, payload.resetUrl);
    } catch (e) {
      this.logger.error(`Password reset email was not sent: ${(e as Error).message}`);
    }
  }

  @OnEvent('swg.**')
  async handle(payload: SwgEvent & { event?: string }, ...rest: unknown[]) {
    const event = payload.event ?? (rest[0] as string | undefined);
    if (!event) return;
    const route = EVENT_ROUTES[event];
    if (!route) return;
    try {
      const base = {
        type: route.type,
        category: route.category,
        severity: route.severity,
        title: payload.title,
        message: payload.message,
        link: payload.link,
        data: payload.data,
      };
      const matched = await this.notifications.evaluateRules(payload.factoryId, event, payload.data ?? {}, base);
      if (matched > 0) return;
      await this.notifications.dispatch({
        factoryId: payload.factoryId,
        ...base,
        roles: [...new Set([...this.OPS, ...route.roles, ...(payload.roles ?? []).filter((r): r is UserRole => r in R)])],
        userIds: payload.userIds,
      });
    } catch (e) {
      this.logger.warn(`notify ${event} failed: ${(e as Error).message}`);
    }
  }
}
