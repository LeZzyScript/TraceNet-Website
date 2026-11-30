"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import DashboardShell from "@/components/DashboardShell";
import { Card } from "@/components/ui/Card";
import { Field, Input, Textarea, Select, FileUpload } from "@/components/ui/Input";
import BarangaySelect, { CEBU_CITY_BARANGAYS } from "@/components/ui/BarangaySelect";
import LocationPinPicker from "@/components/ui/LocationPinPicker";
import PhotoPreviewGrid from "@/components/ui/PhotoPreviewGrid";
import Button from "@/components/ui/Button";
import { useAuth } from "@/components/AuthProvider";
import { isFirebaseConfigured } from "@/lib/firebase";
import { submitWebReport } from "@/lib/liveData";
import { isCloudinaryConfigured, uploadPhoto } from "@/lib/cloudinary";
import { validateReportEvidence } from "@/lib/aiMatcher";
import { CEBU_CITY_CENTER, getBarangayCoords } from "@/lib/geo";
import { NameFields, ContactInput } from "@/components/ui/PersonFields";
import {
  AGE_MAX,
  AGE_MIN,
  composeFullName,
  sanitizeAgeInput,
  validateAge,
  validateContact,
  validateNameParts,
} from "@/lib/validation";
import MissingCasePicker, { LinkedCaseBanner } from "@/components/MissingCasePicker";
import { ensureGuestSession } from "@/lib/liveData";
import { doc, getDoc } from "firebase/firestore";
import { db } from "@/lib/firebase";
import { normalizeReport } from "@/lib/reportMapper";

const BODY_BUILDS = ["Slim", "Average", "Athletic", "Heavy"];

export default function ReportFoundPage() {
  const router = useRouter();
  const { user, profile, loading: authLoading } = useAuth();
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState("");
  const [photoFiles, setPhotoFiles] = useState([]);
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [prefilled, setPrefilled] = useState(false);
  // Step 1 (like the mobile app): the citizen first picks which verified missing person
  // they saw; the sighting is linked to that case (missingReportId).
  const [linkedCase, setLinkedCase] = useState(null);
  const [linkLoading, setLinkLoading] = useState(true);
  const [formData, setFormData] = useState({
    firstName: "",
    middleName: "",
    lastName: "",
    age: "",
    sex: "",
    height: "",
    bodyBuild: "",
    hair: "",
    distinguishingMarks: "",
    eventDate: "",
    eventTime: "",
    location: "",
    barangay: "",
    latitude: CEBU_CITY_CENTER.latitude,
    longitude: CEBU_CITY_CENTER.longitude,
    description: "",
    shelteredAt: "",
    reporterName: "",
    reporterLastName: "",
    reporterFirstName: "",
    reporterMiddleName: "",
    contactNumber: "",
    reporterBarangay: "",
  });
  const [privacyConsent, setPrivacyConsent] = useState(false);

  const isGuest = !authLoading && (!user || user.isAnonymous);

  useEffect(() => {
    if (prefilled || isGuest || (!user && !profile)) return;
    setFormData((prev) => ({
      ...prev,
      reporterName: prev.reporterName || profile?.name || user?.displayName || "",
      contactNumber: prev.contactNumber || profile?.contactNumber || "",
      reporterBarangay: prev.reporterBarangay || profile?.barangay || "",
    }));
    setPrefilled(true);
  }, [user, profile, isGuest, prefilled]);

  // Deep link: /report-found?missingId=<case id> preselects the case.
  useEffect(() => {
    const id = new URLSearchParams(window.location.search).get("missingId");
    if (!id || !db) {
      setLinkLoading(false);
      return;
    }
    (async () => {
      try {
        await ensureGuestSession();
        const snap = await getDoc(doc(db, "reports", id));
        const r = snap.exists() ? normalizeReport(snap.id, snap.data()) : null;
        if (r && r.type === "missing" && (r.status === "verified" || r.status === "forwarded")) {
          setLinkedCase(r);
        }
      } catch {
        // fall back to the picker
      } finally {
        setLinkLoading(false);
      }
    })();
  }, []);

  function selectCase(r) {
    setLinkedCase(r);
    setError("");
    const url = new URL(window.location.href);
    url.searchParams.set("missingId", r.id);
    window.history.replaceState(null, "", url);
    window.scrollTo({ top: 0, behavior: "smooth" });
  }

  function changeCase() {
    setLinkedCase(null);
    const url = new URL(window.location.href);
    url.searchParams.delete("missingId");
    window.history.replaceState(null, "", url);
  }

  function handleAddPhoto(file) {
    if (!file) return;
    setPhotoFiles((prev) => (prev.length >= 3 ? prev : [...prev, file]));
  }

  function handleRemovePhoto(index) {
    setPhotoFiles((prev) => prev.filter((_, i) => i !== index));
  }

  function getFullName() {
    return linkedCase?.name || composeFullName(formData);
  }

  function getGuestReporterParts() {
    return {
      firstName: formData.reporterFirstName,
      middleName: formData.reporterMiddleName,
      lastName: formData.reporterLastName,
    };
  }

  function getReporterFullName() {
    if (isGuest) {
      return composeFullName(getGuestReporterParts());
    }
    return formData.reporterName.trim();
  }

  function handleReviewSubmit(e) {
    e.preventDefault();
    setError("");

    if (!isFirebaseConfigured) {
      setError("Sighting submission is unavailable until Firebase is configured on this deployment.");
      return;
    }

    if (isGuest) {
      if (
        !formData.reporterLastName.trim() ||
        !formData.reporterFirstName.trim() ||
        !formData.contactNumber.trim() ||
        !formData.reporterBarangay.trim()
      ) {
        setError(
          "As a guest reporter, please provide your last name, first name, active contact number, and barangay so officials can verify this sighting."
        );
        return;
      }
      const reporterError = validateNameParts(getGuestReporterParts(), { label: "Your" });
      if (reporterError) {
        setError(reporterError);
        return;
      }
      const contactError = validateContact(formData.contactNumber);
      if (contactError) {
        setError(contactError);
        return;
      }
      const matchedReporterBrgy = CEBU_CITY_BARANGAYS.find(
        (b) => b.toLowerCase() === formData.reporterBarangay.trim().toLowerCase()
      );
      if (!matchedReporterBrgy) {
        setError("Please select your barangay from the Cebu City autofill suggestions.");
        return;
      }
      if (!privacyConsent) {
        setError(
          "Please agree to the Data Privacy Act (RA 10173) & public report visibility notice before submitting as a guest."
        );
        return;
      }
    }

    if (!linkedCase) {
      setError("Please select which missing person you saw first.");
      return;
    }
    if (!isGuest && formData.contactNumber.trim()) {
      const contactError = validateContact(formData.contactNumber, { required: false });
      if (contactError) {
        setError(contactError);
        return;
      }
    }

    const ageError = validateAge(formData.age, { required: false, label: "Approximate age" });
    if (ageError) {
      setError(ageError);
      return;
    }

    const matchedSightingBrgy = CEBU_CITY_BARANGAYS.find(
      (b) => b.toLowerCase() === formData.barangay.trim().toLowerCase()
    );
    if (!matchedSightingBrgy) {
      setError("Please select the Location Found barangay from the Cebu City autofill suggestions.");
      return;
    }

    const fullName = getFullName();
    const check = validateReportEvidence({
      isSighting: true,
      name: fullName,
      location: formData.location,
      barangay: formData.barangay,
      photo: photoFiles[0] || null,
      description: formData.description,
    });
    if (!check.valid) {
      setError(check.errorMessage);
      return;
    }

    setConfirmOpen(true);
  }

  async function handleConfirmSubmit() {
    setError("");
    setSubmitting(true);
    try {
      const fullName = getFullName();
      const photoUrls = [];
      if (photoFiles.length > 0 && isCloudinaryConfigured) {
        const results = await Promise.allSettled(photoFiles.map((f) => uploadPhoto(f)));
        for (const r of results) {
          if (r.status === "fulfilled" && r.value) photoUrls.push(r.value);
        }
      }

      const fullDesc = [
        formData.description.trim(),
        formData.shelteredAt ? `Sheltered at: ${formData.shelteredAt.trim()}` : "",
      ]
        .filter(Boolean)
        .join(" | ");

      const { id } = await submitWebReport(
        {
          type: "sighting",
          missingReportId: linkedCase.id,
          name: linkedCase.name || fullName || "Unidentified person",
          age: formData.age,
          sex: formData.sex,
          height: formData.height,
          bodyBuild: formData.bodyBuild,
          hair: formData.hair.trim(),
          distinguishingMarks: formData.distinguishingMarks.trim(),
          eventDate: formData.eventDate || null,
          eventTime: formData.eventTime || null,
          location: formData.location.trim() || `Brgy. ${formData.barangay}, Cebu City`,
          barangay: formData.barangay,
          latitude: formData.latitude,
          longitude: formData.longitude,
          description: fullDesc,
          photoUrl: photoUrls[0] || null,
          photoUrls,
          reporterName: getReporterFullName(),
          reporterFirstName: isGuest ? formData.reporterFirstName.trim() : "",
          reporterMiddleName: isGuest ? formData.reporterMiddleName.trim() : "",
          reporterLastName: isGuest ? formData.reporterLastName.trim() : "",
          contactNumber: formData.contactNumber.trim(),
          reporterBarangay: formData.reporterBarangay.trim(),
          privacyConsentAccepted: isGuest ? privacyConsent : true,
        },
        user
      );
      setConfirmOpen(false);
      router.push(`/report-submitted?id=${id}${isGuest ? "&guest=1" : ""}`);
    } catch (err) {
      setConfirmOpen(false);
      setError(
        err?.code === "tracenet/invalid-input"
          ? err.message
          : err?.code === "permission-denied"
          ? "Guest submission was blocked by Firestore security rules. Please enable Anonymous Auth in Firebase Console or sign in to submit."
          : "Could not submit your sighting report. Please try again."
      );
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <DashboardShell>
      <div className="max-w-2xl mx-auto">
        <h1 className="font-head font-extrabold text-2xl text-navy-900 mb-1">
          Report a found person
        </h1>
        <p className="text-sm text-ink-500 mb-8">
          Help reunite someone with their family. Attach clear photo(s) and pin the
          current or sighted location for barangay verification.
        </p>

        {isGuest && (
          <div className="mb-6 rounded-md border border-amber-300 bg-amber-50 px-4 py-3 text-sm text-amber-900">
            <strong>Filing as a Guest Reporter:</strong> You can submit a found person
            sighting without an account, but you must provide your{" "}
            <strong>name, active contact number, and barangay</strong> for Barangay/CCPO
            verification.{" "}
            <Link href="/sign-in?next=%2Freport-found" className="font-bold underline">
              Sign in
            </Link>{" "}
            to track your reports and receive match alerts.
          </div>
        )}

        {linkLoading ? (
          <Card className="p-6 text-center text-sm text-ink-400">Loading…</Card>
        ) : !linkedCase ? (
          <MissingCasePicker onSelect={selectCase} />
        ) : (
        <Card className="p-4 sm:p-6">
          <div className="text-[11px] font-extrabold uppercase tracking-wide text-brand-600 mb-2">
            Step 2 of 2 — Sighting details
          </div>
          <LinkedCaseBanner report={linkedCase} onChange={changeCase} />
          <form onSubmit={handleReviewSubmit} className="space-y-4">
            <div>
              <FileUpload
                label={`Upload photos (${photoFiles.length}/3)`}
                fileName={photoFiles.length > 0 ? `${photoFiles.length} photo(s) attached` : undefined}
                onChange={handleAddPhoto}
                hint="Add up to 3 clear photos · JPG or PNG"
              />
              <PhotoPreviewGrid files={photoFiles} onRemove={handleRemovePhoto} />
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <Field label="Approximate age (1–100)">
                <Input
                  type="number"
                  inputMode="numeric"
                  min={AGE_MIN}
                  max={AGE_MAX}
                  step="1"
                  value={formData.age}
                  onChange={(e) => setFormData({ ...formData, age: sanitizeAgeInput(e.target.value) })}
                  placeholder="Ex. 34"
                />
              </Field>
              <Field label="Gender">
                <Select
                  value={formData.sex}
                  onChange={(e) => setFormData({ ...formData, sex: e.target.value })}
                >
                  <option value="">Unknown / not sure</option>
                  <option value="Female">Female</option>
                  <option value="Male">Male</option>
                  <option value="Other">Other</option>
                </Select>
              </Field>
              <Field label="Height (cm)">
                <Input
                  type="number"
                  min="30"
                  max="250"
                  value={formData.height}
                  onChange={(e) => setFormData({ ...formData, height: e.target.value })}
                  placeholder="Ex. 160"
                />
              </Field>
            </div>

            <div>
              <label className="block text-xs font-bold text-navy-900 mb-1.5">Body build</label>
              <div className="flex flex-wrap gap-2">
                {BODY_BUILDS.map((b) => (
                  <button
                    key={b}
                    type="button"
                    onClick={() =>
                      setFormData((prev) => ({ ...prev, bodyBuild: prev.bodyBuild === b ? "" : b }))
                    }
                    className={`px-3 py-1.5 rounded-full text-xs font-bold border transition cursor-pointer ${
                      formData.bodyBuild === b
                        ? "bg-brand-600 text-white border-brand-600"
                        : "bg-white text-ink-600 border-line hover:border-brand-600"
                    }`}
                  >
                    {b}
                  </button>
                ))}
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <Field label="Hair description">
                <Input
                  value={formData.hair}
                  onChange={(e) => setFormData({ ...formData, hair: e.target.value })}
                  placeholder="Ex. Short black wavy hair"
                />
              </Field>
              <Field label="Distinguishing marks">
                <Input
                  value={formData.distinguishingMarks}
                  onChange={(e) =>
                    setFormData({ ...formData, distinguishingMarks: e.target.value })
                  }
                  placeholder="Ex. Mole on left cheek, scar on arm"
                />
              </Field>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <Field label="Date of sighting">
                <Input
                  type="date"
                  value={formData.eventDate}
                  onChange={(e) => setFormData({ ...formData, eventDate: e.target.value })}
                />
              </Field>
              <Field label="Time of sighting">
                <Input
                  type="time"
                  value={formData.eventTime}
                  onChange={(e) => setFormData({ ...formData, eventTime: e.target.value })}
                />
              </Field>
            </div>

            <Field label="Location found">
              <BarangaySelect
                value={formData.barangay}
                placeholder="Start typing a barangay..."
                required
                onChange={(val) =>
                  setFormData((prev) => ({
                    ...prev,
                    barangay: val,
                    location: val.trim() ? `Brgy. ${val.trim()}, Cebu City` : "",
                  }))
                }
                onSelect={(selectedBrgy) => {
                  const coords = getBarangayCoords(selectedBrgy);
                  setFormData((prev) => ({
                    ...prev,
                    barangay: selectedBrgy,
                    latitude: coords ? coords.latitude : prev.latitude,
                    longitude: coords ? coords.longitude : prev.longitude,
                    location: `Brgy. ${selectedBrgy}, Cebu City`,
                  }));
                }}
              />
            </Field>

            <LocationPinPicker
              latitude={formData.latitude}
              longitude={formData.longitude}
              barangay={formData.barangay}
              onSelectLocation={({ latitude, longitude, barangay, locationText }) =>
                setFormData((prev) => ({
                  ...prev,
                  latitude,
                  longitude,
                  barangay: barangay || prev.barangay,
                  location: locationText,
                }))
              }
            />

            <Field label="Current condition / clothing / notes">
              <Textarea
                value={formData.description}
                onChange={(e) => setFormData({ ...formData, description: e.target.value })}
                placeholder="Ex. Disoriented, wearing white blouse and blue jeans..."
              />
            </Field>
            <Field label="Currently sheltered at">
              <Input
                value={formData.shelteredAt}
                onChange={(e) => setFormData({ ...formData, shelteredAt: e.target.value })}
                placeholder="Ex. Brgy. Mabolo hall"
              />
            </Field>

            {isGuest && (
              <div className="rounded-xl border border-amber-200 bg-amber-50/60 p-4 space-y-3">
                <div className="text-xs font-extrabold uppercase tracking-wider text-amber-900">
                  Guest Reporter Verification Details (Required)
                </div>
                <NameFields
                  idPrefix="guest"
                  value={getGuestReporterParts()}
                  onChange={(parts) =>
                    setFormData((f) => ({
                      ...f,
                      reporterFirstName: parts.firstName,
                      reporterMiddleName: parts.middleName,
                      reporterLastName: parts.lastName,
                    }))
                  }
                />
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  <ContactInput
                    id="guest-contact"
                    label="Active contact number"
                    required
                    value={formData.contactNumber}
                    onChange={(v) => setFormData((f) => ({ ...f, contactNumber: v }))}
                  />
                  <Field label="Your barangay">
                    <BarangaySelect
                      value={formData.reporterBarangay}
                      placeholder="Start typing a barangay..."
                      required
                      onChange={(val) =>
                        setFormData((prev) => ({ ...prev, reporterBarangay: val }))
                      }
                      onSelect={(selectedBrgy) =>
                        setFormData((prev) => ({ ...prev, reporterBarangay: selectedBrgy }))
                      }
                    />
                  </Field>
                </div>
                <label className="flex items-start gap-2.5 pt-2 border-t border-amber-200/80 text-xs text-ink-700 cursor-pointer leading-relaxed">
                  <input
                    type="checkbox"
                    checked={privacyConsent}
                    onChange={(e) => setPrivacyConsent(e.target.checked)}
                    className="mt-0.5 h-4 w-4 rounded border-line text-brand-600 shrink-0"
                    required
                  />
                  <span>
                    I understand that details and photographs submitted in this sighting report
                    will be <strong>publicly visible</strong> once verified to help locate and
                    reunite missing persons, and I consent to the processing of my information
                    under the <strong>Data Privacy Act of 2012 (RA 10173)</strong>.
                  </span>
                </label>
              </div>
            )}

            {error && (
              <div className="rounded-md border border-red-200 bg-red-50 px-3.5 py-2.5 text-xs font-semibold text-red-700">
                {error}
              </div>
            )}

            <Button
              type="submit"
              variant="primary"
              className="w-full !mt-6"
              disabled={submitting}
            >
              {isGuest ? "Review & Submit as Guest" : "Review & Submit Sighting"}
            </Button>
          </form>
        </Card>
        )}
      </div>

      {confirmOpen && (
        <div className="fixed inset-0 z-50 bg-slate-950/60 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white rounded-xl max-w-md w-full p-6 border border-line shadow-xl space-y-4">
            <div>
              <h3 className="font-head font-extrabold text-base text-navy-900">
                Confirm Found Person Sighting Details
              </h3>
              <p className="text-xs text-ink-500 mt-0.5">
                Please verify these details before sending the report for barangay verification.
              </p>
            </div>
            <div className="rounded-lg border border-line bg-paper p-3.5 space-y-2 text-xs">
              <div className="flex justify-between gap-2">
                <span className="text-ink-400">Subject</span>
                <span className="font-bold text-navy-900 text-right">
                  {getFullName() || "Unidentified person"}
                  {formData.age ? ` (~${formData.age})` : ""} · {formData.sex || "Gender unknown"}
                </span>
              </div>
              <div>
                <div className="flex justify-between gap-2">
                  <span className="text-ink-400">Photos Attached</span>
                  <span className="font-bold text-navy-900">{photoFiles.length} photo(s)</span>
                </div>
                <PhotoPreviewGrid files={photoFiles} compact />
              </div>
              <div className="flex justify-between gap-2">
                <span className="text-ink-400">Location Found</span>
                <span className="font-bold text-navy-900 text-right">{formData.location}</span>
              </div>
              {formData.shelteredAt && (
                <div className="flex justify-between gap-2">
                  <span className="text-ink-400">Sheltered At</span>
                  <span className="font-bold text-navy-900 text-right">{formData.shelteredAt}</span>
                </div>
              )}
              {formData.description && (
                <div className="pt-1.5 border-t border-dashed border-line">
                  <div className="text-ink-400 mb-0.5">Notes / Clothing</div>
                  <div className="font-semibold text-navy-900">{formData.description}</div>
                </div>
              )}
              {isGuest && (
                <div className="flex justify-between gap-2 pt-1.5 border-t border-dashed border-line">
                  <span className="text-ink-400">Guest Reporter</span>
                  <span className="font-bold text-navy-900 text-right">
                    {getReporterFullName()} ({formData.contactNumber})
                  </span>
                </div>
              )}
            </div>
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setConfirmOpen(false)}
                disabled={submitting}
                className="px-4 py-2 rounded-md border border-line text-xs font-bold text-ink-600 cursor-pointer"
              >
                Edit Form
              </button>
              <button
                type="button"
                onClick={handleConfirmSubmit}
                disabled={submitting}
                className="px-4 py-2 rounded-md bg-brand-600 text-white text-xs font-bold cursor-pointer"
              >
                {submitting ? "Submitting..." : "Confirm & Submit"}
              </button>
            </div>
          </div>
        </div>
      )}
    </DashboardShell>
  );
}
