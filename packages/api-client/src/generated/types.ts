// AUTO-GENERATED. Do not edit.
export interface paths {
    "/health/live": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get: operations["HealthController_live"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/health/ready": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get: operations["HealthController_ready"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/v1/me": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /** Get the authenticated account */
        get: operations["getMe"];
        put?: never;
        post?: never;
        /** Request account deletion (schedules, does not delete immediately) */
        delete: operations["requestMyDeletion"];
        options?: never;
        head?: never;
        /** Update display name, phone, locale, or timezone */
        patch: operations["updateMe"];
        trace?: never;
    };
    "/v1/me/consents": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        /** Record acceptance or withdrawal of a consent document */
        post: operations["recordMyConsent"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/v1/admin/users": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /** List user accounts */
        get: operations["adminListUsers"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/v1/admin/users/{id}": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /** Get a user account */
        get: operations["adminGetUser"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        /** Suspend or reinstate an account (reason required, audited) */
        patch: operations["adminUpdateUserStatus"];
        trace?: never;
    };
    "/v1/admin/audit": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /** Read append-only audit entries (never mutable) */
        get: operations["adminListAudit"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/v1/catalog/categories": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /** List active service categories */
        get: operations["listCatalogCategories"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/v1/catalog/services": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /** List services, optionally filtered by category or name */
        get: operations["listCatalogServices"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/v1/catalog/services/{id}": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /** Get one service and its requirement schema version */
        get: operations["getCatalogService"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/v1/worker/profile": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /** Get the authenticated worker profile */
        get: operations["getMyWorkerProfile"];
        /** Replace display name, bio, and offered services */
        put: operations["replaceMyWorkerProfile"];
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/v1/worker/service-area": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        /** Replace the worker service area (centre + radius) */
        put: operations["replaceMyServiceArea"];
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/v1/worker/availability": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /** Get the weekly availability windows */
        get: operations["getMyAvailability"];
        /** Replace weekly availability windows */
        put: operations["replaceMyAvailability"];
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/v1/admin/workers": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /** List worker profiles */
        get: operations["adminListWorkers"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/v1/admin/workers/{id}": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /** Get a worker profile */
        get: operations["adminGetWorker"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/v1/admin/workers/{id}/verification": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        /** Verify, reject, or suspend a worker (reason required, audited) */
        post: operations["adminDecideWorkerVerification"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/v1/jobs": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /** List jobs owned by the caller (or assigned, for workers) */
        get: operations["listMyJobs"];
        put?: never;
        /** Create a job request from a catalog service */
        post: operations["createJob"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/v1/jobs/{id}": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /** Get a job; exact location only for owner, booked worker, admin */
        get: operations["getJob"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        /** Edit an unbooked job (optimistic concurrency) */
        patch: operations["updateJob"];
        trace?: never;
    };
    "/v1/jobs/{id}/cancel": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        /** Cancel a job and resolve outstanding opportunities/quotes */
        post: operations["cancelJob"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/v1/admin/jobs": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /** List jobs for operations (no private addresses) */
        get: operations["adminListJobs"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/v1/admin/jobs/{id}": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /** Get a job for operations */
        get: operations["adminGetJob"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/v1/worker/opportunities": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /** List ranked job opportunities for the authenticated worker */
        get: operations["listWorkerOpportunities"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/v1/worker/opportunities/{id}/accept": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        /** Accept an opportunity and open a quote submission window */
        post: operations["acceptOpportunity"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/v1/worker/opportunities/{id}/decline": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        /** Decline an opportunity (idempotent) */
        post: operations["declineOpportunity"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/v1/worker/jobs/{jobId}/quotes": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        /** Submit a quote for an accepted opportunity */
        post: operations["submitQuote"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/v1/jobs/{id}/quotes": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /** List quotes submitted for a job owned by the caller */
        get: operations["listJobQuotes"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/v1/quotes/{id}": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /** Get a quote (owning customer or quoting worker only) */
        get: operations["getQuote"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/v1/quotes/{id}/accept": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        /** Accept a quote and create the booking (serialised, idempotent) */
        post: operations["acceptQuote"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/v1/quotes/{id}/reject": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        /** Reject a submitted quote */
        post: operations["rejectQuote"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/v1/quotes/{id}/withdraw": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        /** Withdraw a submitted quote before it is decided */
        post: operations["withdrawQuote"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/v1/admin/quotes": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /** List quotes for operations */
        get: operations["adminListQuotes"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/v1/admin/quotes/{id}": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /** Get a quote for operations */
        get: operations["adminGetQuote"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/v1/bookings": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /** List bookings where the caller is customer or worker */
        get: operations["listBookings"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/v1/bookings/{id}": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /** Get a booking where the caller is a participant */
        get: operations["getBooking"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/v1/bookings/{id}/start": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        /** Worker starts a scheduled booking */
        post: operations["startBooking"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/v1/bookings/{id}/complete": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        /** Worker completes an in-progress booking */
        post: operations["completeBooking"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/v1/bookings/{id}/cancel": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        /** Cancel a pending or scheduled booking with a reason */
        post: operations["cancelBooking"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/v1/media/uploads": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        /** Reserve a quarantined media object and get upload instructions */
        post: operations["createMediaUpload"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/v1/media/{id}/complete": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        /** Confirm upload completion; processing starts asynchronously */
        post: operations["completeMediaUpload"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/v1/media/{id}/download": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /** Get a short-lived download URL for a ready asset */
        get: operations["getMediaDownload"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/v1/admin/media": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /** List media assets */
        get: operations["adminListMedia"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/v1/admin/media/{id}/moderation": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        /** Approve or reject a quarantined asset (reason required, audited) */
        post: operations["adminModerateMedia"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/v1/notification-devices/{id}": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        /** Register or refresh a push device (token never returned) */
        put: operations["registerNotificationDevice"];
        post?: never;
        /** Stop delivering push notifications to a device */
        delete: operations["unregisterNotificationDevice"];
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/v1/notification-preferences": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /** Get notification channel preferences */
        get: operations["getNotificationPreferences"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        /** Update notification channel preferences */
        patch: operations["updateNotificationPreferences"];
        trace?: never;
    };
    "/v1/bookings/{id}/review": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        /** Review the worker after a completed booking */
        post: operations["createBookingReview"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/v1/workers/{id}/reviews": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /** Public list of visible reviews for a worker */
        get: operations["listWorkerReviews"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/v1/admin/reviews": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /** List reviews including hidden ones */
        get: operations["adminListReviews"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/v1/admin/reviews/{id}/moderation": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        /** Hide or restore a review (reason required, audited) */
        post: operations["adminModerateReview"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/v1/bookings/{id}/disputes": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        /** Open a dispute for a completed booking */
        post: operations["openBookingDispute"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/v1/disputes/{id}": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /** Get a dispute where the caller is a participant */
        get: operations["getDispute"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/v1/admin/disputes": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /** List disputes */
        get: operations["adminListDisputes"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/v1/admin/disputes/{id}": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /** Get a dispute */
        get: operations["adminGetDispute"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/v1/admin/disputes/{id}/resolution": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        /** Resolve a dispute (audited; no automatic payment or refund) */
        post: operations["adminResolveDispute"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
}
export type webhooks = Record<string, never>;
export interface components {
    schemas: {
        MeDto: {
            /** Format: uuid */
            id: string;
            /** Format: email */
            email: string;
            displayName: string;
            phone: string | null;
            /** @example en-GB */
            locale: string;
            /** @example Europe/London */
            timezone: string;
            /** @enum {string} */
            status: "active" | "suspended" | "deletion_requested";
            /**
             * @example [
             *       "customer"
             *     ]
             */
            roles: string[];
            /** Format: date-time */
            createdAt: string;
            /** Format: date-time */
            updatedAt: string;
            version: number;
        };
        ApiErrorDto: {
            /** @example JOB_NOT_EDITABLE */
            code: string;
            /** @example The job can no longer be edited. */
            message: string;
            /** @description Safe, non-sensitive metadata about the failure. */
            details?: {
                [key: string]: string;
            };
            /** @description Correlation id echoed from the request. */
            requestId?: string;
        };
        UpdateMeDto: {
            displayName?: string;
            /** @example +447700900123 */
            phone?: Record<string, never>;
            /** @example en-GB */
            locale?: string;
            /** @example Europe/London */
            timezone?: string;
            version: number;
        };
        ConsentRequestDto: {
            /** @enum {string} */
            type: "terms" | "privacy" | "marketing";
            /** @example 2026-01 */
            documentVersion: string;
            /** @description Marketing consent may be withdrawn. */
            accepted: boolean;
        };
        ConsentDto: {
            /** Format: uuid */
            id: string;
            /** @enum {string} */
            type: "terms" | "privacy" | "marketing";
            documentVersion: string;
            accepted: boolean;
            /** Format: date-time */
            recordedAt: string;
        };
        DeletionAcceptedDto: {
            /** @enum {string} */
            status: "deletion_scheduled";
            /** Format: date-time */
            scheduledFor: string;
        };
        AdminUserDto: {
            /** Format: uuid */
            id: string;
            /** Format: email */
            email: string;
            displayName: string;
            /** @enum {string} */
            status: "active" | "suspended" | "deletion_requested";
            roles: string[];
            /** Format: date-time */
            createdAt: string;
            /** Format: date-time */
            updatedAt: string;
            version: number;
        };
        AdminUserPageDto: {
            /** @description Cursor for the next page, or null at the end. */
            nextCursor: string | null;
            items: components["schemas"]["AdminUserDto"][];
        };
        UpdateAdminUserDto: {
            /** @enum {string} */
            status: "active" | "suspended" | "deletion_requested";
            reason: string;
            version: number;
        };
        AuditEntryDto: {
            /** Format: uuid */
            id: string;
            /** Format: uuid */
            actorId: Record<string, never> | null;
            /** @example admin.users.status_changed */
            action: string;
            targetType: string;
            /** Format: uuid */
            targetId: string;
            metadata: {
                [key: string]: string;
            };
            requestId: string | null;
            /** Format: date-time */
            occurredAt: string;
        };
        AuditPageDto: {
            /** @description Cursor for the next page, or null at the end. */
            nextCursor: string | null;
            items: components["schemas"]["AuditEntryDto"][];
        };
        CategoryDto: {
            /** Format: uuid */
            id: string;
            /** @example plumbing */
            slug: string;
            /** @example Plumbing */
            name: string;
            /** @description Ascending display order. */
            sortOrder: number;
            active: boolean;
        };
        CategoryListDto: {
            items: components["schemas"]["CategoryDto"][];
        };
        MoneyDto: {
            /**
             * @description Amount in minor units (pence/cents) as a decimal string.
             * @example 2500
             */
            amountMinor: string;
            /** @example GBP */
            currency: string;
        };
        ServiceDto: {
            /** Format: uuid */
            id: string;
            /** Format: uuid */
            categoryId: string;
            /** @example emergency-leak-repair */
            slug: string;
            /** @example Emergency leak repair */
            name: string;
            description: string;
            /** @description Indicative price floor; the quote remains the commitment. */
            basePrice: components["schemas"]["MoneyDto"];
            durationMinutes: number;
            requirementSchemaVersion: string;
            active: boolean;
        };
        ServicePageDto: {
            /** @description Cursor for the next page, or null at the end. */
            nextCursor: string | null;
            items: components["schemas"]["ServiceDto"][];
        };
        ServiceAreaDto: {
            /** @example 51.5074 */
            latitude: number;
            /** @example -0.1278 */
            longitude: number;
            /** @description Service radius in metres. */
            radiusMeters: number;
        };
        WorkerProfileDto: {
            /**
             * Format: uuid
             * @description Worker profile id.
             */
            id: string;
            /** Format: uuid */
            userId: string;
            displayName: string;
            bio: string | null;
            skillIds: string[];
            /** @enum {string} */
            verificationStatus: "unsubmitted" | "pending" | "verified" | "rejected" | "suspended";
            ratingAverage: string | null;
            ratingCount: number;
            serviceArea: components["schemas"]["ServiceAreaDto"] | null;
            /** Format: date-time */
            updatedAt: string;
            version: number;
        };
        WorkerProfileInputDto: {
            /** @description Version the client last observed. Mismatch is rejected with 409. */
            version: number;
            displayName: string;
            bio?: Record<string, never> | null;
            /** @description Catalog service ids the worker offers. */
            skillIds: string[];
        };
        ServiceAreaInputDto: {
            /** @description Version the client last observed. Mismatch is rejected with 409. */
            version: number;
            serviceArea: components["schemas"]["ServiceAreaDto"];
        };
        AvailabilityWindowDto: {
            /** @description 0 = Sunday. */
            dayOfWeek: number;
            /** @description Minutes after midnight. */
            startMinute: number;
            endMinute: number;
        };
        AvailabilityDto: {
            /** @example Europe/London */
            timezone: string;
            windows: components["schemas"]["AvailabilityWindowDto"][];
            /** Format: date-time */
            updatedAt: string;
            version: number;
        };
        AvailabilityInputDto: {
            /** @description Version the client last observed. Mismatch is rejected with 409. */
            version: number;
            /** @example Europe/London */
            timezone: string;
            windows: components["schemas"]["AvailabilityWindowDto"][];
        };
        AdminWorkerDto: {
            /** Format: uuid */
            id: string;
            /** Format: uuid */
            userId: string;
            displayName: string;
            /** @enum {string} */
            verificationStatus: "unsubmitted" | "pending" | "verified" | "rejected" | "suspended";
            ratingCount: number;
            /** Format: date-time */
            createdAt: string;
            version: number;
        };
        AdminWorkerPageDto: {
            /** @description Cursor for the next page, or null at the end. */
            nextCursor: string | null;
            items: components["schemas"]["AdminWorkerDto"][];
        };
        WorkerVerificationInputDto: {
            /** @description Version the client last observed. Mismatch is rejected with 409. */
            version: number;
            /** @enum {string} */
            decision: "verify" | "reject" | "suspend";
            reason: string;
        };
        JobScheduleDto: {
            /** Format: date-time */
            startAt: string;
            /** Format: date-time */
            endAt: string | null;
            /** @enum {string} */
            flexibility: "fixed" | "flexible";
        };
        JobLocationInputDto: {
            latitude: number;
            longitude: number;
            addressLine1: string;
            addressLine2?: string;
            city: string;
            postcode: string;
        };
        CreateJobDto: {
            /**
             * Format: uuid
             * @description Catalog service id.
             */
            serviceId: string;
            title: string;
            description: string;
            schedule: components["schemas"]["JobScheduleDto"];
            location: components["schemas"]["JobLocationInputDto"];
            requirements?: {
                [key: string]: string;
            };
            /** @description Optional customer budget; never treated as the price. */
            budget?: components["schemas"]["MoneyDto"];
        };
        JobLocationDto: {
            /** @description Withheld when not authorised. */
            latitude: number | null;
            longitude: number | null;
            addressLine1: string | null;
            addressLine2: string | null;
            city: string | null;
            postcode: string | null;
            /** @description False when only an approximate area is exposed. */
            exact: boolean;
            /** @description Approximation radius in metres when not exact. */
            radiusMeters: number;
        };
        JobDto: {
            /** Format: uuid */
            id: string;
            /** Format: uuid */
            customerId: string;
            /** Format: uuid */
            serviceId: string;
            /** @enum {string} */
            status: "draft" | "open" | "matching" | "awaiting_quote_selection" | "booked" | "closed" | "cancelled" | "expired";
            title: string;
            schedule: components["schemas"]["JobScheduleDto"];
            location: components["schemas"]["JobLocationDto"];
            /** Format: date-time */
            createdAt: string;
            /** Format: date-time */
            updatedAt: string;
            version: number;
            description: string;
            requirements: {
                [key: string]: string;
            };
            budget: components["schemas"]["MoneyDto"] | null;
            /** @description Number of submitted quotes visible to the owner. */
            quoteCount: number;
            /** Format: uuid */
            acceptedQuoteId: string | null;
        };
        JobSummaryDto: {
            /** Format: uuid */
            id: string;
            /** Format: uuid */
            customerId: string;
            /** Format: uuid */
            serviceId: string;
            /** @enum {string} */
            status: "draft" | "open" | "matching" | "awaiting_quote_selection" | "booked" | "closed" | "cancelled" | "expired";
            title: string;
            schedule: components["schemas"]["JobScheduleDto"];
            location: components["schemas"]["JobLocationDto"];
            /** Format: date-time */
            createdAt: string;
            /** Format: date-time */
            updatedAt: string;
            version: number;
        };
        JobPageDto: {
            /** @description Cursor for the next page, or null at the end. */
            nextCursor: string | null;
            items: components["schemas"]["JobSummaryDto"][];
        };
        UpdateJobDto: {
            /** @description Version the client last observed. Mismatch is rejected with 409. */
            version: number;
            title?: string;
            description?: string;
            schedule?: components["schemas"]["JobScheduleDto"];
            requirements?: {
                [key: string]: string;
            };
        };
        CancelJobDto: {
            /** @description Version the client last observed. Mismatch is rejected with 409. */
            version: number;
            reason: string;
        };
        GeoPointDto: {
            latitude: number;
            longitude: number;
        };
        AdminJobDto: {
            /** Format: uuid */
            id: string;
            /** Format: uuid */
            customerId: string;
            /** @enum {string} */
            status: "draft" | "open" | "matching" | "awaiting_quote_selection" | "booked" | "closed" | "cancelled" | "expired";
            title: string;
            schedule: components["schemas"]["JobScheduleDto"];
            /** @description Approximate area only; no address. */
            area: components["schemas"]["GeoPointDto"];
            /** Format: date-time */
            createdAt: string;
            version: number;
        };
        AdminJobPageDto: {
            /** @description Cursor for the next page, or null at the end. */
            nextCursor: string | null;
            items: components["schemas"]["AdminJobDto"][];
        };
        OpportunityJobDto: {
            /** Format: uuid */
            jobId: string;
            /** Format: uuid */
            serviceId: string;
            title: string;
            schedule: components["schemas"]["JobScheduleDto"];
            /** @description Approximate area; the exact address is never sent pre-booking. */
            approximateArea: components["schemas"]["GeoPointDto"];
            /** @description Distance from the worker service area, in metres. */
            distanceMeters: number;
            budget: components["schemas"]["MoneyDto"] | null;
        };
        OpportunityDto: {
            /** Format: uuid */
            id: string;
            /** @enum {string} */
            status: "open" | "accepted" | "declined" | "expired" | "withdrawn";
            job: components["schemas"]["OpportunityJobDto"];
            /** @description Opaque ranking score; ordering is stable for equal scores. */
            rankScore: string;
            /** Format: date-time */
            expiresAt: string;
            /** Format: date-time */
            createdAt: string;
            version: number;
        };
        OpportunityPageDto: {
            /** @description Cursor for the next page, or null at the end. */
            nextCursor: string | null;
            items: components["schemas"]["OpportunityDto"][];
        };
        AcceptOpportunityDto: {
            /** @description Version the client last observed. Mismatch is rejected with 409. */
            version: number;
        };
        OpportunityAcceptedDto: {
            /** Format: uuid */
            opportunityId: string;
            /** @enum {string} */
            status: "accepted";
            /** Format: date-time */
            acceptedAt: string;
            /** Format: date-time */
            quoteDeadlineAt: string;
        };
        DeclineOpportunityDto: {
            /** @description Version the client last observed. Mismatch is rejected with 409. */
            version: number;
            reason?: string;
        };
        OpportunityDeclinedDto: {
            /** Format: uuid */
            opportunityId: string;
            /** @enum {string} */
            status: "declined";
        };
        QuoteLineItemInputDto: {
            description: string;
            quantity: number;
            /**
             * @description Unit price in minor units as a non-negative decimal string.
             * @example 4500
             */
            unitAmountMinor: string;
        };
        CreateQuoteDto: {
            lineItems: components["schemas"]["QuoteLineItemInputDto"][];
            /**
             * Format: date-time
             * @description Quote expiry; must be in the future and within job policy.
             */
            validUntil: string;
            message?: string;
        };
        QuoteLineItemDto: {
            /** Format: uuid */
            id: string;
            description: string;
            quantity: number;
            unitPrice: components["schemas"]["MoneyDto"];
            /** @description Server-computed quantity x unit price. */
            amount: components["schemas"]["MoneyDto"];
        };
        QuoteDto: {
            /** Format: uuid */
            id: string;
            /** Format: uuid */
            jobId: string;
            /** Format: uuid */
            workerId: string;
            /** @enum {string} */
            status: "draft" | "submitted" | "accepted" | "rejected" | "withdrawn" | "expired" | "superseded";
            total: components["schemas"]["MoneyDto"];
            lineItems: components["schemas"]["QuoteLineItemDto"][];
            message: string | null;
            /** Format: date-time */
            validUntil: string;
            /** Format: date-time */
            submittedAt: Record<string, never> | null;
            /** Format: date-time */
            decidedAt: Record<string, never> | null;
            /** Format: date-time */
            createdAt: string;
            /** Format: date-time */
            updatedAt: string;
            version: number;
        };
        QuotePageDto: {
            /** @description Cursor for the next page, or null at the end. */
            nextCursor: string | null;
            items: components["schemas"]["QuoteDto"][];
        };
        AcceptQuoteDto: {
            /** @description Version the client last observed. Mismatch is rejected with 409. */
            version: number;
        };
        QuoteAcceptedDto: {
            /** Format: uuid */
            quoteId: string;
            /** @enum {string} */
            status: "accepted";
            /**
             * Format: uuid
             * @description Booking created by acceptance.
             */
            bookingId: string;
            total: components["schemas"]["MoneyDto"];
        };
        RejectQuoteDto: {
            /** @description Version the client last observed. Mismatch is rejected with 409. */
            version: number;
            reason: string;
        };
        WithdrawQuoteDto: {
            /** @description Version the client last observed. Mismatch is rejected with 409. */
            version: number;
            reason?: string;
        };
        AdminQuoteDto: {
            /** Format: uuid */
            id: string;
            /** Format: uuid */
            jobId: string;
            /** Format: uuid */
            workerId: string;
            /** @enum {string} */
            status: "draft" | "submitted" | "accepted" | "rejected" | "withdrawn" | "expired" | "superseded";
            total: components["schemas"]["MoneyDto"];
            /** Format: date-time */
            submittedAt: Record<string, never>;
            /** Format: date-time */
            createdAt: string;
            version: number;
        };
        AdminQuotePageDto: {
            /** @description Cursor for the next page, or null at the end. */
            nextCursor: string | null;
            items: components["schemas"]["AdminQuoteDto"][];
        };
        BookingDto: {
            /** Format: uuid */
            id: string;
            /** Format: uuid */
            jobId: string;
            /** Format: uuid */
            quoteId: string;
            /** Format: uuid */
            customerId: string;
            /** Format: uuid */
            workerId: string;
            /** @enum {string} */
            status: "pending_payment" | "scheduled" | "in_progress" | "completed" | "cancelled";
            total: components["schemas"]["MoneyDto"];
            /** Format: date-time */
            scheduledStartAt: string;
            /** Format: date-time */
            scheduledEndAt: string | null;
            /** Format: date-time */
            startedAt: Record<string, never> | null;
            /** Format: date-time */
            completedAt: Record<string, never> | null;
            /** Format: date-time */
            cancelledAt: Record<string, never> | null;
            /** @description Whether the booking may still be disputed (completed within policy window). */
            disputeEligible: boolean;
            /** Format: date-time */
            createdAt: string;
            /** Format: date-time */
            updatedAt: string;
            version: number;
        };
        BookingPageDto: {
            /** @description Cursor for the next page, or null at the end. */
            nextCursor: string | null;
            items: components["schemas"]["BookingDto"][];
        };
        BookingTransitionDto: {
            /** @description Version the client last observed. Mismatch is rejected with 409. */
            version: number;
            note?: string;
        };
        CancelBookingDto: {
            /** @description Version the client last observed. Mismatch is rejected with 409. */
            version: number;
            reason: string;
        };
        CreateUploadDto: {
            /** @enum {string} */
            contentType: "image/jpeg" | "image/png" | "image/webp";
            /** @description Declared size in bytes; re-verified on completion. */
            byteSize: number;
            checksumSha256: string;
            /** @enum {string} */
            purpose: "job_photo" | "worker_document" | "dispute_evidence";
        };
        UploadTicketDto: {
            /** Format: uuid */
            mediaId: string;
            uploadUrl: string;
            requiredHeaders: {
                [key: string]: string;
            };
            /** Format: date-time */
            expiresAt: string;
        };
        CompleteUploadDto: {
            /** @description Version the client last observed. Mismatch is rejected with 409. */
            version: number;
        };
        MediaAssetDto: {
            /** Format: uuid */
            id: string;
            /** Format: uuid */
            ownerId: string;
            /** @enum {string} */
            purpose: "job_photo" | "worker_document" | "dispute_evidence";
            /** @enum {string} */
            status: "quarantine" | "processing" | "ready" | "rejected" | "deleted";
            /** @enum {string} */
            contentType: "image/jpeg" | "image/png" | "image/webp";
            byteSize: number;
            checksumSha256: string;
            /** Format: date-time */
            readyAt: Record<string, never> | null;
            /** Format: date-time */
            createdAt: string;
            version: number;
        };
        MediaDownloadDto: {
            /** @description Short-lived download URL. */
            url: string;
            /** Format: date-time */
            expiresAt: string;
        };
        AdminMediaPageDto: {
            /** @description Cursor for the next page, or null at the end. */
            nextCursor: string | null;
            items: components["schemas"]["MediaAssetDto"][];
        };
        MediaModerationDto: {
            /** @description Version the client last observed. Mismatch is rejected with 409. */
            version: number;
            /** @enum {string} */
            decision: "approve" | "reject";
            reason: string;
        };
        RegisterDeviceDto: {
            /** @enum {string} */
            platform: "ios" | "android";
            /** @description Push token; stored encrypted/hashed, never returned. */
            token: string;
            /** @example 1.4.0 */
            appVersion: string;
            /** @example en-GB */
            locale?: string;
        };
        NotificationDeviceDto: {
            /**
             * Format: uuid
             * @description Client-generated device id.
             */
            id: string;
            /** @enum {string} */
            platform: "ios" | "android";
            /** @example 1.4.0 */
            appVersion: string;
            /** Format: date-time */
            registeredAt: string;
            version: number;
        };
        QuietHoursDto: {
            startMinute: number;
            endMinute: number;
            /** @example Europe/London */
            timezone: string;
        };
        NotificationPreferencesDto: {
            pushEnabled: boolean;
            emailEnabled: boolean;
            /** @description Marketing requires explicit consent. */
            marketingEnabled: boolean;
            quietHours: components["schemas"]["QuietHoursDto"] | null;
            /** Format: date-time */
            updatedAt: string;
            version: number;
        };
        UpdateNotificationPreferencesDto: {
            pushEnabled?: boolean;
            emailEnabled?: boolean;
            marketingEnabled?: boolean;
            quietHours?: components["schemas"]["QuietHoursDto"] | null;
            version: number;
        };
        CreateReviewDto: {
            rating: number;
            comment?: string;
            tags?: string[];
        };
        ReviewDto: {
            /** Format: uuid */
            id: string;
            /** Format: uuid */
            workerId: string;
            rating: number;
            comment: string | null;
            reviewerDisplayName: string | null;
            tags: string[];
            /** Format: date-time */
            createdAt: string;
        };
        ReviewPageDto: {
            /** @description Cursor for the next page, or null at the end. */
            nextCursor: string | null;
            items: components["schemas"]["ReviewDto"][];
        };
        AdminReviewDto: {
            /** Format: uuid */
            id: string;
            /** Format: uuid */
            workerId: string;
            rating: number;
            comment: string | null;
            reviewerDisplayName: string | null;
            tags: string[];
            /** Format: date-time */
            createdAt: string;
            /** Format: uuid */
            bookingId: string;
            /** Format: uuid */
            reviewerId: string;
            /** @enum {string} */
            visibility: "visible" | "hidden";
            version: number;
        };
        AdminReviewPageDto: {
            /** @description Cursor for the next page, or null at the end. */
            nextCursor: string | null;
            items: components["schemas"]["AdminReviewDto"][];
        };
        ReviewModerationDto: {
            /** @description Version the client last observed. Mismatch is rejected with 409. */
            version: number;
            /** @enum {string} */
            decision: "hide" | "restore";
            reason: string;
        };
        CreateDisputeDto: {
            /** @enum {string} */
            reason: "not_completed" | "quality" | "safety" | "payment_issue" | "other";
            description: string;
            /** @description Media asset ids the caller owns; evidence is quarantined. */
            evidenceMediaIds?: string[];
        };
        DisputeEvidenceDto: {
            /** Format: uuid */
            mediaId: string;
            /** @enum {string} */
            status: "quarantine" | "processing" | "ready" | "rejected" | "deleted";
            /** Format: date-time */
            attachedAt: string;
        };
        DisputeResolutionDto: {
            /** @enum {string} */
            outcome: "customer" | "worker" | "split" | "no_action";
            summary: string;
            /** Format: date-time */
            resolvedAt: string;
            /**
             * Format: uuid
             * @description Administrator who resolved it.
             */
            resolvedBy: string;
        };
        DisputeDto: {
            /** Format: uuid */
            id: string;
            /** Format: uuid */
            bookingId: string;
            /** Format: uuid */
            openedBy: string;
            /** @enum {string} */
            status: "open" | "under_review" | "resolved" | "closed";
            /** @enum {string} */
            reason: "not_completed" | "quality" | "safety" | "payment_issue" | "other";
            description: string;
            evidence: components["schemas"]["DisputeEvidenceDto"][];
            resolution: components["schemas"]["DisputeResolutionDto"] | null;
            /** Format: date-time */
            createdAt: string;
            /** Format: date-time */
            updatedAt: string;
            version: number;
        };
        DisputePageDto: {
            /** @description Cursor for the next page, or null at the end. */
            nextCursor: string | null;
            items: components["schemas"]["DisputeDto"][];
        };
        ResolveDisputeDto: {
            /** @description Version the client last observed. Mismatch is rejected with 409. */
            version: number;
            /** @enum {string} */
            outcome: "customer" | "worker" | "split" | "no_action";
            summary: string;
        };
    };
    responses: never;
    parameters: never;
    requestBodies: never;
    headers: never;
    pathItems: never;
}
export type $defs = Record<string, never>;
export interface operations {
    HealthController_live: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content?: never;
            };
        };
    };
    HealthController_ready: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content?: never;
            };
        };
    };
    getMe: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["MeDto"];
                };
            };
            /** @description Missing, expired, or invalid access token. */
            401: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ApiErrorDto"];
                };
            };
            /** @description Authenticated but not permitted for this resource. */
            403: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ApiErrorDto"];
                };
            };
        };
    };
    requestMyDeletion: {
        parameters: {
            query?: never;
            header: {
                /** @description Client-generated key (16-128 chars) making this request safe to retry. */
                "Idempotency-Key": string;
            };
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["DeletionAcceptedDto"];
                };
            };
            /** @description Missing, expired, or invalid access token. */
            401: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ApiErrorDto"];
                };
            };
            /** @description Authenticated but not permitted for this resource. */
            403: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ApiErrorDto"];
                };
            };
            /** @description The idempotency key was reused with a different request, or the resource changed concurrently. */
            409: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ApiErrorDto"];
                };
            };
        };
    };
    updateMe: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["UpdateMeDto"];
            };
        };
        responses: {
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["MeDto"];
                };
            };
            /** @description Missing, expired, or invalid access token. */
            401: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ApiErrorDto"];
                };
            };
            /** @description Authenticated but not permitted for this resource. */
            403: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ApiErrorDto"];
                };
            };
        };
    };
    recordMyConsent: {
        parameters: {
            query?: never;
            header: {
                /** @description Client-generated key (16-128 chars) making this request safe to retry. */
                "Idempotency-Key": string;
            };
            path?: never;
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["ConsentRequestDto"];
            };
        };
        responses: {
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ConsentDto"];
                };
            };
            /** @description Missing, expired, or invalid access token. */
            401: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ApiErrorDto"];
                };
            };
            /** @description Authenticated but not permitted for this resource. */
            403: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ApiErrorDto"];
                };
            };
            /** @description The idempotency key was reused with a different request, or the resource changed concurrently. */
            409: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ApiErrorDto"];
                };
            };
        };
    };
    adminListUsers: {
        parameters: {
            query?: {
                status?: "active" | "suspended" | "deletion_requested";
                /** @description Email or display-name prefix. */
                query?: string;
            };
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["AdminUserPageDto"];
                };
            };
            /** @description Missing, expired, or invalid access token. */
            401: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ApiErrorDto"];
                };
            };
            /** @description Authenticated but not permitted for this resource. */
            403: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ApiErrorDto"];
                };
            };
        };
    };
    adminGetUser: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                id: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["AdminUserDto"];
                };
            };
            /** @description Missing, expired, or invalid access token. */
            401: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ApiErrorDto"];
                };
            };
            /** @description Authenticated but not permitted for this resource. */
            403: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ApiErrorDto"];
                };
            };
        };
    };
    adminUpdateUserStatus: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                id: string;
            };
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["UpdateAdminUserDto"];
            };
        };
        responses: {
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["AdminUserDto"];
                };
            };
            /** @description Missing, expired, or invalid access token. */
            401: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ApiErrorDto"];
                };
            };
            /** @description Authenticated but not permitted for this resource. */
            403: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ApiErrorDto"];
                };
            };
        };
    };
    adminListAudit: {
        parameters: {
            query?: {
                actorId?: string;
                action?: string;
                from?: string;
                to?: string;
            };
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["AuditPageDto"];
                };
            };
            /** @description Missing, expired, or invalid access token. */
            401: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ApiErrorDto"];
                };
            };
            /** @description Authenticated but not permitted for this resource. */
            403: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ApiErrorDto"];
                };
            };
        };
    };
    listCatalogCategories: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["CategoryListDto"];
                };
            };
        };
    };
    listCatalogServices: {
        parameters: {
            query?: {
                /** @description Opaque forward cursor from a previous page. Omit for the first page. */
                cursor?: string;
                limit?: number;
                categoryId?: string;
                /** @description Case-insensitive name search. */
                query?: string;
            };
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ServicePageDto"];
                };
            };
        };
    };
    getCatalogService: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                id: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ServiceDto"];
                };
            };
        };
    };
    getMyWorkerProfile: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["WorkerProfileDto"];
                };
            };
            /** @description Missing, expired, or invalid access token. */
            401: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ApiErrorDto"];
                };
            };
            /** @description Authenticated but not permitted for this resource. */
            403: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ApiErrorDto"];
                };
            };
        };
    };
    replaceMyWorkerProfile: {
        parameters: {
            query?: never;
            header: {
                /** @description Client-generated key (16-128 chars) making this request safe to retry. */
                "Idempotency-Key": string;
            };
            path?: never;
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["WorkerProfileInputDto"];
            };
        };
        responses: {
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["WorkerProfileDto"];
                };
            };
            /** @description Missing, expired, or invalid access token. */
            401: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ApiErrorDto"];
                };
            };
            /** @description Authenticated but not permitted for this resource. */
            403: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ApiErrorDto"];
                };
            };
            /** @description The idempotency key was reused with a different request, or the resource changed concurrently. */
            409: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ApiErrorDto"];
                };
            };
        };
    };
    replaceMyServiceArea: {
        parameters: {
            query?: never;
            header: {
                /** @description Client-generated key (16-128 chars) making this request safe to retry. */
                "Idempotency-Key": string;
            };
            path?: never;
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["ServiceAreaInputDto"];
            };
        };
        responses: {
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["WorkerProfileDto"];
                };
            };
            /** @description Missing, expired, or invalid access token. */
            401: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ApiErrorDto"];
                };
            };
            /** @description Authenticated but not permitted for this resource. */
            403: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ApiErrorDto"];
                };
            };
            /** @description The idempotency key was reused with a different request, or the resource changed concurrently. */
            409: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ApiErrorDto"];
                };
            };
        };
    };
    getMyAvailability: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["AvailabilityDto"];
                };
            };
            /** @description Missing, expired, or invalid access token. */
            401: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ApiErrorDto"];
                };
            };
            /** @description Authenticated but not permitted for this resource. */
            403: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ApiErrorDto"];
                };
            };
        };
    };
    replaceMyAvailability: {
        parameters: {
            query?: never;
            header: {
                /** @description Client-generated key (16-128 chars) making this request safe to retry. */
                "Idempotency-Key": string;
            };
            path?: never;
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["AvailabilityInputDto"];
            };
        };
        responses: {
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["AvailabilityDto"];
                };
            };
            /** @description Missing, expired, or invalid access token. */
            401: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ApiErrorDto"];
                };
            };
            /** @description Authenticated but not permitted for this resource. */
            403: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ApiErrorDto"];
                };
            };
            /** @description The idempotency key was reused with a different request, or the resource changed concurrently. */
            409: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ApiErrorDto"];
                };
            };
        };
    };
    adminListWorkers: {
        parameters: {
            query?: {
                /** @description Opaque forward cursor from a previous page. Omit for the first page. */
                cursor?: string;
                limit?: number;
                verificationStatus?: "unsubmitted" | "pending" | "verified" | "rejected" | "suspended";
                query?: string;
            };
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["AdminWorkerPageDto"];
                };
            };
            /** @description Missing, expired, or invalid access token. */
            401: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ApiErrorDto"];
                };
            };
            /** @description Authenticated but not permitted for this resource. */
            403: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ApiErrorDto"];
                };
            };
        };
    };
    adminGetWorker: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                id: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["AdminWorkerDto"];
                };
            };
            /** @description Missing, expired, or invalid access token. */
            401: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ApiErrorDto"];
                };
            };
            /** @description Authenticated but not permitted for this resource. */
            403: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ApiErrorDto"];
                };
            };
        };
    };
    adminDecideWorkerVerification: {
        parameters: {
            query?: never;
            header: {
                /** @description Client-generated key (16-128 chars) making this request safe to retry. */
                "Idempotency-Key": string;
            };
            path: {
                id: string;
            };
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["WorkerVerificationInputDto"];
            };
        };
        responses: {
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["AdminWorkerDto"];
                };
            };
            /** @description Missing, expired, or invalid access token. */
            401: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ApiErrorDto"];
                };
            };
            /** @description Authenticated but not permitted for this resource. */
            403: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ApiErrorDto"];
                };
            };
            /** @description The idempotency key was reused with a different request, or the resource changed concurrently. */
            409: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ApiErrorDto"];
                };
            };
        };
    };
    listMyJobs: {
        parameters: {
            query?: {
                /** @description Opaque forward cursor from a previous page. Omit for the first page. */
                cursor?: string;
                limit?: number;
                status?: "draft" | "open" | "matching" | "awaiting_quote_selection" | "booked" | "closed" | "cancelled" | "expired";
                serviceId?: string;
                scheduledAfter?: string;
            };
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["JobPageDto"];
                };
            };
            /** @description Missing, expired, or invalid access token. */
            401: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ApiErrorDto"];
                };
            };
            /** @description Authenticated but not permitted for this resource. */
            403: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ApiErrorDto"];
                };
            };
        };
    };
    createJob: {
        parameters: {
            query?: never;
            header: {
                /** @description Client-generated key (16-128 chars) making this request safe to retry. */
                "Idempotency-Key": string;
            };
            path?: never;
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["CreateJobDto"];
            };
        };
        responses: {
            201: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["JobDto"];
                };
            };
            /** @description Missing, expired, or invalid access token. */
            401: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ApiErrorDto"];
                };
            };
            /** @description Authenticated but not permitted for this resource. */
            403: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ApiErrorDto"];
                };
            };
            /** @description The idempotency key was reused with a different request, or the resource changed concurrently. */
            409: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ApiErrorDto"];
                };
            };
        };
    };
    getJob: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                id: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["JobDto"];
                };
            };
            /** @description Missing, expired, or invalid access token. */
            401: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ApiErrorDto"];
                };
            };
            /** @description Authenticated but not permitted for this resource. */
            403: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ApiErrorDto"];
                };
            };
        };
    };
    updateJob: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                id: string;
            };
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["UpdateJobDto"];
            };
        };
        responses: {
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["JobDto"];
                };
            };
            /** @description Missing, expired, or invalid access token. */
            401: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ApiErrorDto"];
                };
            };
            /** @description Authenticated but not permitted for this resource. */
            403: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ApiErrorDto"];
                };
            };
        };
    };
    cancelJob: {
        parameters: {
            query?: never;
            header: {
                /** @description Client-generated key (16-128 chars) making this request safe to retry. */
                "Idempotency-Key": string;
            };
            path: {
                id: string;
            };
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["CancelJobDto"];
            };
        };
        responses: {
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["JobDto"];
                };
            };
            /** @description Missing, expired, or invalid access token. */
            401: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ApiErrorDto"];
                };
            };
            /** @description Authenticated but not permitted for this resource. */
            403: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ApiErrorDto"];
                };
            };
            /** @description The idempotency key was reused with a different request, or the resource changed concurrently. */
            409: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ApiErrorDto"];
                };
            };
        };
    };
    adminListJobs: {
        parameters: {
            query?: {
                /** @description Opaque forward cursor from a previous page. Omit for the first page. */
                cursor?: string;
                limit?: number;
                status?: "draft" | "open" | "matching" | "awaiting_quote_selection" | "booked" | "closed" | "cancelled" | "expired";
                customerId?: string;
                /** @description Matches title or public reference. */
                query?: string;
            };
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["AdminJobPageDto"];
                };
            };
            /** @description Missing, expired, or invalid access token. */
            401: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ApiErrorDto"];
                };
            };
            /** @description Authenticated but not permitted for this resource. */
            403: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ApiErrorDto"];
                };
            };
        };
    };
    adminGetJob: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                id: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["AdminJobDto"];
                };
            };
            /** @description Missing, expired, or invalid access token. */
            401: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ApiErrorDto"];
                };
            };
            /** @description Authenticated but not permitted for this resource. */
            403: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ApiErrorDto"];
                };
            };
        };
    };
    listWorkerOpportunities: {
        parameters: {
            query?: {
                /** @description Opaque forward cursor from a previous page. Omit for the first page. */
                cursor?: string;
                limit?: number;
                status?: "open" | "accepted" | "declined" | "expired" | "withdrawn";
            };
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["OpportunityPageDto"];
                };
            };
            /** @description Missing, expired, or invalid access token. */
            401: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ApiErrorDto"];
                };
            };
            /** @description Authenticated but not permitted for this resource. */
            403: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ApiErrorDto"];
                };
            };
        };
    };
    acceptOpportunity: {
        parameters: {
            query?: never;
            header: {
                /** @description Client-generated key (16-128 chars) making this request safe to retry. */
                "Idempotency-Key": string;
            };
            path: {
                id: string;
            };
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["AcceptOpportunityDto"];
            };
        };
        responses: {
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["OpportunityAcceptedDto"];
                };
            };
            /** @description Missing, expired, or invalid access token. */
            401: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ApiErrorDto"];
                };
            };
            /** @description Authenticated but not permitted for this resource. */
            403: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ApiErrorDto"];
                };
            };
            /** @description The idempotency key was reused with a different request, or the resource changed concurrently. */
            409: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ApiErrorDto"];
                };
            };
        };
    };
    declineOpportunity: {
        parameters: {
            query?: never;
            header: {
                /** @description Client-generated key (16-128 chars) making this request safe to retry. */
                "Idempotency-Key": string;
            };
            path: {
                id: string;
            };
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["DeclineOpportunityDto"];
            };
        };
        responses: {
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["OpportunityDeclinedDto"];
                };
            };
            /** @description Missing, expired, or invalid access token. */
            401: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ApiErrorDto"];
                };
            };
            /** @description Authenticated but not permitted for this resource. */
            403: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ApiErrorDto"];
                };
            };
            /** @description The idempotency key was reused with a different request, or the resource changed concurrently. */
            409: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ApiErrorDto"];
                };
            };
        };
    };
    submitQuote: {
        parameters: {
            query?: never;
            header: {
                /** @description Client-generated key (16-128 chars) making this request safe to retry. */
                "Idempotency-Key": string;
            };
            path: {
                jobId: string;
            };
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["CreateQuoteDto"];
            };
        };
        responses: {
            201: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["QuoteDto"];
                };
            };
            /** @description Missing, expired, or invalid access token. */
            401: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ApiErrorDto"];
                };
            };
            /** @description Authenticated but not permitted for this resource. */
            403: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ApiErrorDto"];
                };
            };
            /** @description The idempotency key was reused with a different request, or the resource changed concurrently. */
            409: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ApiErrorDto"];
                };
            };
        };
    };
    listJobQuotes: {
        parameters: {
            query?: {
                /** @description Opaque forward cursor from a previous page. Omit for the first page. */
                cursor?: string;
                limit?: number;
                status?: "draft" | "submitted" | "accepted" | "rejected" | "withdrawn" | "expired" | "superseded";
            };
            header?: never;
            path: {
                id: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["QuotePageDto"];
                };
            };
            /** @description Missing, expired, or invalid access token. */
            401: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ApiErrorDto"];
                };
            };
            /** @description Authenticated but not permitted for this resource. */
            403: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ApiErrorDto"];
                };
            };
        };
    };
    getQuote: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                id: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["QuoteDto"];
                };
            };
            /** @description Missing, expired, or invalid access token. */
            401: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ApiErrorDto"];
                };
            };
            /** @description Authenticated but not permitted for this resource. */
            403: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ApiErrorDto"];
                };
            };
        };
    };
    acceptQuote: {
        parameters: {
            query?: never;
            header: {
                /** @description Client-generated key (16-128 chars) making this request safe to retry. */
                "Idempotency-Key": string;
            };
            path: {
                id: string;
            };
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["AcceptQuoteDto"];
            };
        };
        responses: {
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["QuoteAcceptedDto"];
                };
            };
            /** @description Missing, expired, or invalid access token. */
            401: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ApiErrorDto"];
                };
            };
            /** @description Authenticated but not permitted for this resource. */
            403: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ApiErrorDto"];
                };
            };
            /** @description The idempotency key was reused with a different request, or the resource changed concurrently. */
            409: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ApiErrorDto"];
                };
            };
        };
    };
    rejectQuote: {
        parameters: {
            query?: never;
            header: {
                /** @description Client-generated key (16-128 chars) making this request safe to retry. */
                "Idempotency-Key": string;
            };
            path: {
                id: string;
            };
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["RejectQuoteDto"];
            };
        };
        responses: {
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["QuoteDto"];
                };
            };
            /** @description Missing, expired, or invalid access token. */
            401: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ApiErrorDto"];
                };
            };
            /** @description Authenticated but not permitted for this resource. */
            403: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ApiErrorDto"];
                };
            };
            /** @description The idempotency key was reused with a different request, or the resource changed concurrently. */
            409: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ApiErrorDto"];
                };
            };
        };
    };
    withdrawQuote: {
        parameters: {
            query?: never;
            header: {
                /** @description Client-generated key (16-128 chars) making this request safe to retry. */
                "Idempotency-Key": string;
            };
            path: {
                id: string;
            };
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["WithdrawQuoteDto"];
            };
        };
        responses: {
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["QuoteDto"];
                };
            };
            /** @description Missing, expired, or invalid access token. */
            401: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ApiErrorDto"];
                };
            };
            /** @description Authenticated but not permitted for this resource. */
            403: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ApiErrorDto"];
                };
            };
            /** @description The idempotency key was reused with a different request, or the resource changed concurrently. */
            409: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ApiErrorDto"];
                };
            };
        };
    };
    adminListQuotes: {
        parameters: {
            query?: {
                /** @description Opaque forward cursor from a previous page. Omit for the first page. */
                cursor?: string;
                limit?: number;
                status?: "draft" | "submitted" | "accepted" | "rejected" | "withdrawn" | "expired" | "superseded";
                jobId?: string;
            };
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["AdminQuotePageDto"];
                };
            };
            /** @description Missing, expired, or invalid access token. */
            401: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ApiErrorDto"];
                };
            };
            /** @description Authenticated but not permitted for this resource. */
            403: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ApiErrorDto"];
                };
            };
        };
    };
    adminGetQuote: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                id: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["AdminQuoteDto"];
                };
            };
            /** @description Missing, expired, or invalid access token. */
            401: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ApiErrorDto"];
                };
            };
            /** @description Authenticated but not permitted for this resource. */
            403: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ApiErrorDto"];
                };
            };
        };
    };
    listBookings: {
        parameters: {
            query?: {
                /** @description Opaque forward cursor from a previous page. Omit for the first page. */
                cursor?: string;
                limit?: number;
                status?: "pending_payment" | "scheduled" | "in_progress" | "completed" | "cancelled";
            };
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["BookingPageDto"];
                };
            };
            /** @description Missing, expired, or invalid access token. */
            401: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ApiErrorDto"];
                };
            };
            /** @description Authenticated but not permitted for this resource. */
            403: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ApiErrorDto"];
                };
            };
        };
    };
    getBooking: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                id: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["BookingDto"];
                };
            };
            /** @description Missing, expired, or invalid access token. */
            401: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ApiErrorDto"];
                };
            };
            /** @description Authenticated but not permitted for this resource. */
            403: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ApiErrorDto"];
                };
            };
        };
    };
    startBooking: {
        parameters: {
            query?: never;
            header: {
                /** @description Client-generated key (16-128 chars) making this request safe to retry. */
                "Idempotency-Key": string;
            };
            path: {
                id: string;
            };
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["BookingTransitionDto"];
            };
        };
        responses: {
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["BookingDto"];
                };
            };
            /** @description Missing, expired, or invalid access token. */
            401: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ApiErrorDto"];
                };
            };
            /** @description Authenticated but not permitted for this resource. */
            403: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ApiErrorDto"];
                };
            };
            /** @description The idempotency key was reused with a different request, or the resource changed concurrently. */
            409: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ApiErrorDto"];
                };
            };
        };
    };
    completeBooking: {
        parameters: {
            query?: never;
            header: {
                /** @description Client-generated key (16-128 chars) making this request safe to retry. */
                "Idempotency-Key": string;
            };
            path: {
                id: string;
            };
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["BookingTransitionDto"];
            };
        };
        responses: {
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["BookingDto"];
                };
            };
            /** @description Missing, expired, or invalid access token. */
            401: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ApiErrorDto"];
                };
            };
            /** @description Authenticated but not permitted for this resource. */
            403: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ApiErrorDto"];
                };
            };
            /** @description The idempotency key was reused with a different request, or the resource changed concurrently. */
            409: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ApiErrorDto"];
                };
            };
        };
    };
    cancelBooking: {
        parameters: {
            query?: never;
            header: {
                /** @description Client-generated key (16-128 chars) making this request safe to retry. */
                "Idempotency-Key": string;
            };
            path: {
                id: string;
            };
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["CancelBookingDto"];
            };
        };
        responses: {
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["BookingDto"];
                };
            };
            /** @description Missing, expired, or invalid access token. */
            401: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ApiErrorDto"];
                };
            };
            /** @description Authenticated but not permitted for this resource. */
            403: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ApiErrorDto"];
                };
            };
            /** @description The idempotency key was reused with a different request, or the resource changed concurrently. */
            409: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ApiErrorDto"];
                };
            };
        };
    };
    createMediaUpload: {
        parameters: {
            query?: never;
            header: {
                /** @description Client-generated key (16-128 chars) making this request safe to retry. */
                "Idempotency-Key": string;
            };
            path?: never;
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["CreateUploadDto"];
            };
        };
        responses: {
            201: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["UploadTicketDto"];
                };
            };
            /** @description Missing, expired, or invalid access token. */
            401: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ApiErrorDto"];
                };
            };
            /** @description Authenticated but not permitted for this resource. */
            403: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ApiErrorDto"];
                };
            };
            /** @description The idempotency key was reused with a different request, or the resource changed concurrently. */
            409: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ApiErrorDto"];
                };
            };
        };
    };
    completeMediaUpload: {
        parameters: {
            query?: never;
            header: {
                /** @description Client-generated key (16-128 chars) making this request safe to retry. */
                "Idempotency-Key": string;
            };
            path: {
                id: string;
            };
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["CompleteUploadDto"];
            };
        };
        responses: {
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["MediaAssetDto"];
                };
            };
            /** @description Missing, expired, or invalid access token. */
            401: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ApiErrorDto"];
                };
            };
            /** @description Authenticated but not permitted for this resource. */
            403: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ApiErrorDto"];
                };
            };
            /** @description The idempotency key was reused with a different request, or the resource changed concurrently. */
            409: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ApiErrorDto"];
                };
            };
        };
    };
    getMediaDownload: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                id: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["MediaDownloadDto"];
                };
            };
            /** @description Missing, expired, or invalid access token. */
            401: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ApiErrorDto"];
                };
            };
            /** @description Authenticated but not permitted for this resource. */
            403: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ApiErrorDto"];
                };
            };
        };
    };
    adminListMedia: {
        parameters: {
            query?: {
                /** @description Opaque forward cursor from a previous page. Omit for the first page. */
                cursor?: string;
                limit?: number;
                status?: "quarantine" | "processing" | "ready" | "rejected" | "deleted";
                purpose?: "job_photo" | "worker_document" | "dispute_evidence";
            };
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["AdminMediaPageDto"];
                };
            };
            /** @description Missing, expired, or invalid access token. */
            401: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ApiErrorDto"];
                };
            };
            /** @description Authenticated but not permitted for this resource. */
            403: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ApiErrorDto"];
                };
            };
        };
    };
    adminModerateMedia: {
        parameters: {
            query?: never;
            header: {
                /** @description Client-generated key (16-128 chars) making this request safe to retry. */
                "Idempotency-Key": string;
            };
            path: {
                id: string;
            };
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["MediaModerationDto"];
            };
        };
        responses: {
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["MediaAssetDto"];
                };
            };
            /** @description Missing, expired, or invalid access token. */
            401: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ApiErrorDto"];
                };
            };
            /** @description Authenticated but not permitted for this resource. */
            403: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ApiErrorDto"];
                };
            };
            /** @description The idempotency key was reused with a different request, or the resource changed concurrently. */
            409: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ApiErrorDto"];
                };
            };
        };
    };
    registerNotificationDevice: {
        parameters: {
            query?: never;
            header: {
                /** @description Client-generated key (16-128 chars) making this request safe to retry. */
                "Idempotency-Key": string;
            };
            path: {
                id: string;
            };
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["RegisterDeviceDto"];
            };
        };
        responses: {
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["NotificationDeviceDto"];
                };
            };
            /** @description Missing, expired, or invalid access token. */
            401: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ApiErrorDto"];
                };
            };
            /** @description Authenticated but not permitted for this resource. */
            403: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ApiErrorDto"];
                };
            };
            /** @description The idempotency key was reused with a different request, or the resource changed concurrently. */
            409: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ApiErrorDto"];
                };
            };
        };
    };
    unregisterNotificationDevice: {
        parameters: {
            query?: never;
            header: {
                /** @description Client-generated key (16-128 chars) making this request safe to retry. */
                "Idempotency-Key": string;
            };
            path: {
                id: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description Device unregistered. */
            204: {
                headers: {
                    [name: string]: unknown;
                };
                content?: never;
            };
            /** @description Missing, expired, or invalid access token. */
            401: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ApiErrorDto"];
                };
            };
            /** @description Authenticated but not permitted for this resource. */
            403: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ApiErrorDto"];
                };
            };
            /** @description The idempotency key was reused with a different request, or the resource changed concurrently. */
            409: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ApiErrorDto"];
                };
            };
        };
    };
    getNotificationPreferences: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["NotificationPreferencesDto"];
                };
            };
            /** @description Missing, expired, or invalid access token. */
            401: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ApiErrorDto"];
                };
            };
            /** @description Authenticated but not permitted for this resource. */
            403: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ApiErrorDto"];
                };
            };
        };
    };
    updateNotificationPreferences: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["UpdateNotificationPreferencesDto"];
            };
        };
        responses: {
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["NotificationPreferencesDto"];
                };
            };
            /** @description Missing, expired, or invalid access token. */
            401: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ApiErrorDto"];
                };
            };
            /** @description Authenticated but not permitted for this resource. */
            403: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ApiErrorDto"];
                };
            };
        };
    };
    createBookingReview: {
        parameters: {
            query?: never;
            header: {
                /** @description Client-generated key (16-128 chars) making this request safe to retry. */
                "Idempotency-Key": string;
            };
            path: {
                id: string;
            };
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["CreateReviewDto"];
            };
        };
        responses: {
            201: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ReviewDto"];
                };
            };
            /** @description Missing, expired, or invalid access token. */
            401: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ApiErrorDto"];
                };
            };
            /** @description Authenticated but not permitted for this resource. */
            403: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ApiErrorDto"];
                };
            };
            /** @description The idempotency key was reused with a different request, or the resource changed concurrently. */
            409: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ApiErrorDto"];
                };
            };
        };
    };
    listWorkerReviews: {
        parameters: {
            query?: {
                /** @description Opaque forward cursor from a previous page. Omit for the first page. */
                cursor?: string;
                limit?: number;
                rating?: number;
            };
            header?: never;
            path: {
                id: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ReviewPageDto"];
                };
            };
        };
    };
    adminListReviews: {
        parameters: {
            query?: {
                /** @description Opaque forward cursor from a previous page. Omit for the first page. */
                cursor?: string;
                limit?: number;
                rating?: number;
            };
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["AdminReviewPageDto"];
                };
            };
            /** @description Missing, expired, or invalid access token. */
            401: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ApiErrorDto"];
                };
            };
            /** @description Authenticated but not permitted for this resource. */
            403: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ApiErrorDto"];
                };
            };
        };
    };
    adminModerateReview: {
        parameters: {
            query?: never;
            header: {
                /** @description Client-generated key (16-128 chars) making this request safe to retry. */
                "Idempotency-Key": string;
            };
            path: {
                id: string;
            };
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["ReviewModerationDto"];
            };
        };
        responses: {
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["AdminReviewDto"];
                };
            };
            /** @description Missing, expired, or invalid access token. */
            401: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ApiErrorDto"];
                };
            };
            /** @description Authenticated but not permitted for this resource. */
            403: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ApiErrorDto"];
                };
            };
            /** @description The idempotency key was reused with a different request, or the resource changed concurrently. */
            409: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ApiErrorDto"];
                };
            };
        };
    };
    openBookingDispute: {
        parameters: {
            query?: never;
            header: {
                /** @description Client-generated key (16-128 chars) making this request safe to retry. */
                "Idempotency-Key": string;
            };
            path: {
                id: string;
            };
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["CreateDisputeDto"];
            };
        };
        responses: {
            201: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["DisputeDto"];
                };
            };
            /** @description Missing, expired, or invalid access token. */
            401: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ApiErrorDto"];
                };
            };
            /** @description Authenticated but not permitted for this resource. */
            403: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ApiErrorDto"];
                };
            };
            /** @description The idempotency key was reused with a different request, or the resource changed concurrently. */
            409: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ApiErrorDto"];
                };
            };
        };
    };
    getDispute: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                id: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["DisputeDto"];
                };
            };
            /** @description Missing, expired, or invalid access token. */
            401: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ApiErrorDto"];
                };
            };
            /** @description Authenticated but not permitted for this resource. */
            403: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ApiErrorDto"];
                };
            };
        };
    };
    adminListDisputes: {
        parameters: {
            query?: {
                /** @description Opaque forward cursor from a previous page. Omit for the first page. */
                cursor?: string;
                limit?: number;
                status?: "open" | "under_review" | "resolved" | "closed";
            };
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["DisputePageDto"];
                };
            };
            /** @description Missing, expired, or invalid access token. */
            401: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ApiErrorDto"];
                };
            };
            /** @description Authenticated but not permitted for this resource. */
            403: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ApiErrorDto"];
                };
            };
        };
    };
    adminGetDispute: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                id: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["DisputeDto"];
                };
            };
            /** @description Missing, expired, or invalid access token. */
            401: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ApiErrorDto"];
                };
            };
            /** @description Authenticated but not permitted for this resource. */
            403: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ApiErrorDto"];
                };
            };
        };
    };
    adminResolveDispute: {
        parameters: {
            query?: never;
            header: {
                /** @description Client-generated key (16-128 chars) making this request safe to retry. */
                "Idempotency-Key": string;
            };
            path: {
                id: string;
            };
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["ResolveDisputeDto"];
            };
        };
        responses: {
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["DisputeDto"];
                };
            };
            /** @description Missing, expired, or invalid access token. */
            401: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ApiErrorDto"];
                };
            };
            /** @description Authenticated but not permitted for this resource. */
            403: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ApiErrorDto"];
                };
            };
            /** @description The idempotency key was reused with a different request, or the resource changed concurrently. */
            409: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ApiErrorDto"];
                };
            };
        };
    };
}
