import { Router } from "express";
import { authenticate } from "../../middleware/auth.middleware";
import { campaignController } from "./campaign.controller";
import { campaignThanksController } from "./campaign_thanks/campaign-thanks.controller";
import { resultPhotoUpload } from "./campaign_shift_result/result-photo-upload.middleware";
import { campaignSubmissionController } from "./campaign_submission/campaign_submission.controller";
import { areaSuggestionController } from "../campaign_planning/area-suggestion.controller";

const router = Router();

/**
 * @route   POST /api/v1/campaigns
 * @desc    Create a new campaign under an organization (must be that org's owner); optionally link reports
 * @access  Private
 * @body    { organizationId, title, description?, reportIds?, latitude?, longitude? }
 */
router.post("/", authenticate, campaignController.createCampaign);

/**
 * @route   GET /api/v1/campaigns
 * @desc    List campaigns with optional filters and pagination
 * @access  Private
 * @query   search?, status?, createdBy?, managerId?, page, limit, sortBy (createdAt|updatedAt|title), sortOrder (asc|desc);
 *          admins only (403): area_id?, area_view? (upcoming|cleaned), month? (YYYY-MM, Vietnam time, with cleaned)
 */
router.get("/", authenticate, campaignController.getCampaigns);

/**
 * @route   GET /api/v1/campaigns/all
 * @desc    All campaigns with status ACTIVE only (no pagination)
 * @access  Private
 */
router.get("/all", authenticate, campaignController.getAllActiveCampaigns);

/**
 * @route   GET /api/v1/campaigns/by-ids
 * @desc    Campaigns by campaignIds (max 100 UUIDs)
 * @access  Private
 * @query   campaignIds — comma-separated or repeated
 */
router.get("/by-ids", authenticate, campaignController.getCampaignsByIds);

/**
 * @route   GET /api/v1/campaigns/create-eligibility
 * @desc    Whether the caller may create a campaign for the organization, with reasons
 * @access  Private
 * @query   organizationId
 */
router.get(
  "/create-eligibility",
  authenticate,
  campaignController.getCreateEligibility,
);

/**
 * @route   GET /api/v1/campaigns/area-suggestions
 * @desc    UC02: areas to clean near a point, from free waste points and the dumpsite-risk forecast,
 *          ranked, each with a suggested action (caller needs CAMPAIGN_CREATE in the organization)
 * @access  Private
 * @query   organizationId, latitude, longitude, radiusKm? (≤15, default 5), limit? (≤50), campaignId?
 */
router.get("/area-suggestions", authenticate, ...areaSuggestionController.list);

/**
 * @route   POST /api/v1/campaigns/:id/area-suggestions
 * @desc    UC02: record that the campaign uses a suggested area (tier and action computed server-side)
 * @access  Private (campaign manager)
 * @body    { cellKey }
 */
router.post("/:id/area-suggestions", authenticate, ...areaSuggestionController.record);

/**
 * @route   GET /api/v1/campaigns/my
 * @desc    List campaigns that the user is owner or their join request is approved
 * @access  Private
 * @query   search?, status?, page, limit, sortBy (createdAt|updatedAt|title), sortOrder (asc|desc)
 */
router.get("/my", authenticate, campaignController.getMyCampaigns);

/**
 * @route   GET /api/v1/campaigns/admin/awaiting-multi-submission-review
 * @desc    Campaigns with more than one submission awaiting approve/reject (admin)
 * @access  Private (Admin only)
 * @query   page, limit, sortBy (createdAt|updatedAt|title), sortOrder (asc|desc)
 */
router.get(
  "/admin/awaiting-multi-submission-review",
  authenticate,
  campaignController.getCampaignsAwaitingMultiSubmissionReview,
);

/**
 * @route   GET /api/v1/campaigns/:id
 * @desc    Get campaign by ID
 * @access  Private
 */
router.get("/:id", authenticate, campaignController.getCampaignById);

/**
 * @route   GET /api/v1/campaigns/:id/completion-review
 * @desc    Completion submission (or a preview before marking done, with Layer 1 per report),
 *          totals, shifts, rejection count, whether result verification handed the campaign to the
 *          admin, and every trash point under verification with its votes
 * @access  Private (Admin or campaign manager)
 */
router.get(
  "/:id/completion-review",
  authenticate,
  campaignController.getCompletionReview,
);

/**
 * @route   PUT /api/v1/campaigns/:id/completion-review
 * @desc    Admin decision on a campaign marked done: cancel (reason) at any time, approve
 *          only once result verification handed it over
 * @access  Private (Admin only)
 * @body    { decision: approve|cancel, rejectReason? }
 */
router.put(
  "/:id/completion-review",
  authenticate,
  campaignController.adminReviewCampaignCompletion,
);

/**
 * @route   PUT|DELETE /api/v1/campaigns/:id/thanks
 * @desc    "Cảm ơn đội dọn" on a completed campaign (specs/019): one per user, no points; DELETE removes it
 * @access  Private
 */
router.put("/:id/thanks", authenticate, ...campaignThanksController.thank);
router.delete("/:id/thanks", authenticate, ...campaignThanksController.unthank);

/**
 * @route   GET /api/v1/campaigns/:id/verification
 * @desc    Result verification: each meeting point holding a trash point declared cleaned (latest
 *          round) with its trash points (photos, Layer 1, the viewer's own first), status, window,
 *          vote counts, the viewer's vote and whether they may vote; scores and every vote for
 *          admins and the campaign's managers
 * @access  Private (anyone signed in once waiting for completion or completed; managers, admins always)
 */
router.get("/:id/verification", authenticate, campaignController.getVerification);

/**
 * @route   PUT /api/v1/campaigns/:id/verification/:meetingPointId/vote
 * @desc    Vote on a meeting point while its window is open (not the organization's members, the
 *          campaign's managers or its volunteers); "down" needs a note or a photo and report_ids
 *          (the trash points of the round not clean); 20 new votes a day
 * @access  Private
 * @body    { value: up|down, note?, photo_url?, report_ids?, latitude?, longitude?, accuracy? }
 */
router.put(
  "/:id/verification/:meetingPointId/vote",
  authenticate,
  campaignController.voteMeetingPoint,
);

/**
 * @route   DELETE /api/v1/campaigns/:id/verification/:meetingPointId/vote
 * @desc    Take one's vote back while the window is open; the meeting point is re-scored (its
 *          status never moves back)
 * @access  Private
 */
router.delete(
  "/:id/verification/:meetingPointId/vote",
  authenticate,
  campaignController.unvoteMeetingPoint,
);

/**
 * @route   PUT /api/v1/campaigns/:id/verification/:meetingPointId/decision
 * @desc    Admin: verify or reject a flagged meeting point (reject needs a reason and report_ids,
 *          the trash points that did not pass); the campaign is then decided
 * @access  Private (Admin only)
 * @body    { decision: verify|reject, reason?, report_ids? }
 */
router.put(
  "/:id/verification/:meetingPointId/decision",
  authenticate,
  campaignController.decideMeetingPoint,
);

/**
 * @route   POST /api/v1/campaigns/:id/submit
 * @desc    Send a draft (or a campaign waiting for changes) for admin review; locks its reports
 * @access  Private (Campaign manager)
 */
router.post("/:id/submit", authenticate, campaignController.submitCampaign);

/**
 * @route   PUT /api/v1/campaigns/:id/review
 * @desc    Admin: approve, request_revision or block a campaign waiting for review
 * @access  Private (Admin only, not a member of the campaign's organization)
 * @body    { decision, reason? } — reason required unless approving
 */
router.put("/:id/review", authenticate, campaignController.reviewCampaign);

/**
 * @route   POST /api/v1/campaigns/:id/cancel
 * @desc    Cancel an upcoming, running, or approved-and-under-review campaign (creator or owner)
 * @access  Private
 * @body    { reason } — required
 */
router.post("/:id/cancel", authenticate, campaignController.cancelCampaign);

/**
 * @route   GET /api/v1/campaigns/:id/history
 * @desc    Status changes and edits under review
 * @access  Private (Campaign manager or admin)
 */
router.get("/:id/history", authenticate, campaignController.getCampaignHistory);

/**
 * @route   PUT /api/v1/campaigns/:id/verify
 * @desc    Deprecated, use /:id/review. status 1 approves, 2 blocks (or bans when running)
 * @access  Private (Admin only)
 */
router.put("/:id/verify", authenticate, campaignController.adminVerifyCampaign);

/**
 * @route   PUT /api/v1/campaigns/:id/mark-done
 * @desc    Manager: mark the campaign done (every shift ended); the submission is built from the
 *          shifts' results; reports no shift handled need a reason (422 CAMPAIGN_REPORTS_UNHANDLED);
 *          result verification opens a 72 h voting round per trash point declared cleaned
 * @access  Private (Campaign manager)
 * @body    { unhandled?: [{ reportId, reason }] }
 */
router.put("/:id/mark-done", authenticate, campaignController.markCampaignDone);

/**
 * @route   POST /api/v1/campaigns/:id/completion-verification
 * @desc    Legacy campaign-level clean / not clean: 410, residents vote per trash point
 * @access  Private
 */
router.post(
  "/:id/completion-verification",
  authenticate,
  campaignController.completionVerificationGone,
);

/**
 * @route   POST /api/v1/campaigns/:id/attendance-qr, POST /api/v1/campaigns/:id/attendance-check-in
 * @desc    Legacy per-campaign attendance: 410, attendance is per shift (spec 4.1)
 * @access  Private
 */
router.post("/:id/attendance-qr", authenticate, campaignController.legacyAttendanceGone);
router.post("/:id/attendance-check-in", authenticate, campaignController.legacyAttendanceGone);

/**
 * @route   POST /api/v1/campaigns/:id/attendance/scan
 * @desc    Check in (first scan) or out (later scan) with a shift's dynamic QR and the device's GPS
 * @access  Private
 * @body    { token, latitude, longitude, accuracy, scannedAt? }
 */
router.post("/:id/attendance/scan", authenticate, campaignController.scanAttendance);

/**
 * @route   POST /api/v1/campaigns/:id/shifts/:shiftId/attendance/session
 * @desc    Open the shift's QR session (up to 60 minutes) or return the open one (leader or managers)
 * @access  Private
 */
router.post(
  "/:id/shifts/:shiftId/attendance/session",
  authenticate,
  campaignController.openAttendanceSession,
);

/**
 * @route   GET /api/v1/campaigns/:id/shifts/:shiftId/attendance/qr
 * @desc    The current dynamic code of the open session; ask again every `periodSec`
 * @access  Private (leader or managers)
 */
router.get("/:id/shifts/:shiftId/attendance/qr", authenticate, campaignController.getAttendanceQr);

/**
 * @route   POST /api/v1/campaigns/:id/shifts/:shiftId/attendance/close
 * @desc    Close the sessions and check out everyone still checked in (leader or managers)
 * @access  Private
 */
router.post(
  "/:id/shifts/:shiftId/attendance/close",
  authenticate,
  campaignController.closeAttendance,
);

/**
 * @route   POST /api/v1/campaigns/:id/shifts/:shiftId/attendance/manual
 * @desc    Record someone by hand with a reason; at most 20% of those present (leader or managers)
 * @access  Private
 * @body    { userId, reason, checkInAt? }
 */
router.post(
  "/:id/shifts/:shiftId/attendance/manual",
  authenticate,
  campaignController.addManualAttendance,
);

/**
 * @route   POST /api/v1/campaigns/:id/shifts/:shiftId/attendance/:userId/exclude
 * @desc    Take an attendance out of the points (e.g. a flagged scan), with a reason (leader or managers)
 * @access  Private
 * @body    { reason }
 */
router.post(
  "/:id/shifts/:shiftId/attendance/:userId/exclude",
  authenticate,
  campaignController.excludeAttendance,
);

/**
 * @route   POST /api/v1/campaigns/:id/shifts/:shiftId/attendance/:userId/restore
 * @desc    Put an excluded attendance back into the points (leader or managers)
 * @access  Private
 */
router.post(
  "/:id/shifts/:shiftId/attendance/:userId/restore",
  authenticate,
  campaignController.restoreAttendance,
);

/**
 * @route   GET /api/v1/campaigns/:id/shifts/:shiftId/attendance
 * @desc    Who is present on the shift, with eligibility (leader, managers, platform admins)
 * @access  Private
 */
router.get(
  "/:id/shifts/:shiftId/attendance",
  authenticate,
  campaignController.getShiftAttendance,
);

/**
 * @route   GET /api/v1/campaigns/:id/shift-overview
 * @desc    Every shift's status, attendance and result figures, with campaign totals (anyone signed in on a public campaign; managers, admins always)
 * @access  Private
 */
router.get("/:id/shift-overview", authenticate, campaignController.getShiftOverview);

/**
 * @route   GET /api/v1/campaigns/:id/shifts/:shiftId/result
 * @desc    The shift's status; its submitted result (with the photos chosen for it) for anyone on a public campaign; the full photo pool for managers, admins, its leader and volunteers who attended
 * @access  Private
 */
router.get("/:id/shifts/:shiftId/result", authenticate, campaignController.getShiftResult);

/**
 * @route   PUT /api/v1/campaigns/:id/shifts/:shiftId/result
 * @desc    Submit or replace the shift's result, once started, while the campaign runs (leader or managers)
 * @access  Private
 * @body    { description, wasteBags?, wasteKg?, reports: [{ reportId, status, beforeUrls[], afterUrls[] }], mediaIds[] }
 *          (photos before / after uploaded through result-photos, or already saved)
 */
router.put("/:id/shifts/:shiftId/result", authenticate, campaignController.saveShiftResult);

/**
 * @route   POST /api/v1/campaigns/:id/shifts/:shiftId/result-photos
 * @desc    Upload a photo before / after of one of the shift's trash reports (the original file,
 *          ≤ 15 MB, JPEG/PNG/HEIC/WebP) with where it was taken pinned; graded at once (Layer 1)
 * @access  Private (leader or managers)
 * @body    multipart: file, reportId, side (before|after), pinLat, pinLng
 */
router.post(
  "/:id/shifts/:shiftId/result-photos",
  authenticate,
  resultPhotoUpload,
  campaignController.uploadResultPhoto,
);

/**
 * @route   POST /api/v1/campaigns/:id/shifts/:shiftId/end
 * @desc    End a running shift early once it has a result; checks everyone out (leader or managers)
 * @access  Private
 */
router.post("/:id/shifts/:shiftId/end", authenticate, campaignController.endShiftEarly);

/**
 * @route   POST /api/v1/campaigns/:id/shifts/:shiftId/media
 * @desc    Add a photo or video to the shift's pool (volunteers who attended, leader, managers)
 * @access  Private
 * @body    { url, kind: "image" | "video" }
 */
router.post("/:id/shifts/:shiftId/media", authenticate, campaignController.addShiftMedia);

/**
 * @route   DELETE /api/v1/campaigns/:id/shifts/:shiftId/media/:mediaId
 * @desc    Remove a photo from the pool (its uploader, the leader or managers)
 * @access  Private
 */
router.delete(
  "/:id/shifts/:shiftId/media/:mediaId",
  authenticate,
  campaignController.removeShiftMedia,
);

/**
 * @route   PUT /api/v1/campaigns/:id
 * @desc    Update campaign by ID
 * @access  Private (Campaign manager only)
 */
router.put("/:id", authenticate, campaignController.updateCampaign);

/**
 * @route   DELETE /api/v1/campaigns/:id
 * @desc    Soft delete campaign by ID
 * @access  Private (Campaign manager only)
 */
router.delete("/:id", authenticate, campaignController.deleteCampaign);

// =====================
// Campaign managers (scoped by campaign id)
// =====================

/**
 * @route   POST /api/v1/campaigns/:id/add-managers
 * @access  Private
 * @body    { userIds: string[] }
 */
router.post("/:id/add-managers", authenticate, campaignController.addManagers);

/**
 * @route   POST /api/v1/campaigns/:id/remove-manager
 * @access  Private
 * @body    { userId }
 */
router.post(
  "/:id/remove-manager",
  authenticate,
  campaignController.removeManager,
);

/**
 * @route   GET /api/v1/campaigns/:id/managers
 * @access  Private
 * @query   userId?, page, limit, sortBy (assignedAt|userId|createdAt), sortOrder (asc|desc)
 */
router.get(
  "/:id/managers",
  authenticate,
  campaignController.getCampaignManagers,
);

// =====================
// Joining Request Routes
// =====================

/**
 * @route   GET /api/v1/campaigns/:id/registration-options
 * @desc    Shifts the caller can register for, with counts, overlaps and their absence record
 * @access  Private
 */
router.get(
  "/:id/registration-options",
  authenticate,
  campaignController.getRegistrationOptions,
);

/**
 * @route   PUT /api/v1/campaigns/:id/registrations/me
 * @desc    Replace the caller's shifts (no approval, never capped); [] leaves the campaign
 * @access  Private
 * @body    { shiftIds: string[], acceptConditions?: boolean }
 */
router.put(
  "/:id/registrations/me",
  authenticate,
  campaignController.updateMyRegistrations,
);

/**
 * @route   GET /api/v1/campaigns/:id/registrations
 * @desc    Each shift with the people registered for it, read only (managers, registered volunteers, admins), and when nearby residents may be invited again
 * @access  Private
 */
router.get(
  "/:id/registrations",
  authenticate,
  campaignController.getCampaignRegistrations,
);

/**
 * @route   POST /api/v1/campaigns/:id/invite-nearby
 * @desc    Invite residents within 5 km of the meeting points to fill short shifts (managers, once per 24 h)
 * @access  Private
 */
router.post("/:id/invite-nearby", authenticate, campaignController.inviteNearby);

/**
 * @route   POST /api/v1/campaigns/:id/shifts/:shiftId/close
 * @desc    Turn a shift off before it starts; its volunteers are told to pick another shift (managers)
 * @access  Private
 */
router.post("/:id/shifts/:shiftId/close", authenticate, campaignController.closeShift);

/**
 * @route   PUT /api/v1/campaigns/:id/shifts/:shiftId/leader
 * @desc    Choose who leads a shift that has not ended; must be on the campaign's team (managers)
 * @access  Private
 * @body    { leaderUserId }
 */
router.put("/:id/shifts/:shiftId/leader", authenticate, campaignController.setShiftLeader);

/**
 * @route   GET /api/v1/campaigns/volunteers/approved
 * @desc    People registered for at least one shift (managers, volunteers, admins), paginated
 * @access  Private
 * @query   campaignId (required), volunteerId?, page, limit, sortBy (createdAt|updatedAt), sortOrder (asc|desc)
 */
router.get(
  "/volunteers/approved",
  authenticate,
  campaignController.getApprovedVolunteers,
);

// =====================
// Submission Routes
// =====================

/**
 * @route   POST /api/v1/campaigns/:id/submissions
 * @desc    Create a submission (title, description in body); attach draft results from the DB
 * @access  Private (Campaign manager only)
 */
router.post(
  "/:id/submissions",
  authenticate,
  campaignSubmissionController.createSubmission,
);

/**
 * @route   GET /api/v1/campaigns/:id/submissions
 * @desc    List submissions with optional filters and pagination
 * @access  Private
 * @query   status?, submittedBy?, search?, page, limit, sortBy (createdAt|updatedAt|title), sortOrder (asc|desc)
 */
router.get(
  "/:id/submissions",
  authenticate,
  campaignSubmissionController.getSubmissions,
);

/**
 * @route   GET /api/v1/campaigns/:id/submissions/current-results
 * @desc    Draft results for this campaign (not yet submitted / no submission id)
 * @access  Private
 */
router.get(
  "/:id/submissions/current-results",
  authenticate,
  campaignSubmissionController.getCurrentResults,
);

/**
 * @route   GET /api/v1/campaigns/submissions/:submissionId
 * @desc    Get submission detail (with all results and files)
 * @access  Private
 */
router.get(
  "/submissions/:submissionId",
  authenticate,
  campaignSubmissionController.getSubmissionDetail,
);

/**
 * @route   POST /api/v1/campaigns/submissions/:submissionId/results
 * @desc    Add a result to an existing submission
 * @access  Private (Submitter only)
 */
router.post(
  "/submissions/:submissionId/results",
  authenticate,
  campaignSubmissionController.addResult,
);

/**
 * @route   PUT /api/v1/campaigns/submissions/:submissionId/process
 * @desc    Approve or reject a submission
 * @access  Private (Campaign manager only)
 * @body    { approved }
 */
router.put(
  "/submissions/:submissionId/process",
  authenticate,
  campaignSubmissionController.processSubmission,
);

export default router;
