import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { PatientEditScreen } from "@/features/patients/PatientEditScreen";
import { patientService } from "@/features/patients/patientService";
import type { PatientDetail } from "@/features/patients/types";

describe("Screen 11: Patient Edit (11-patient-edit.html & Doc 03 §6.2)", () => {
  const mockPatient: PatientDetail = {
    id: "p-200",
    mrn: "MRN-2026-00555",
    name: "Zainab Bibi",
    sex: "F",
    phone: "03001122334",
    date_of_birth: "1995-08-22",
    branch_id: "br-01",
    branch_name: "Main Branch",
    created_at: "2026-02-01T10:00:00Z",
    updated_at: "2026-10-20T10:00:00Z",
    is_cross_branch: false,
    version: "2026-10-20T10:00:00Z",
    contacts: [],
    consents: [],
  };

  let mockService: typeof patientService;
  const mockOnSuccess = vi.fn();
  const mockOnCancel = vi.fn();

  beforeEach(() => {
    vi.clearAllMocks();
    mockService = {
      ...patientService,
      getPatient: vi.fn().mockResolvedValue(mockPatient),
      updatePatient: vi.fn().mockResolvedValue(mockPatient),
    };
  });

  it("pre-fills form with existing patient demographics", async () => {
    render(
      <PatientEditScreen
        patientId="p-200"
        service={mockService}
        onSuccess={mockOnSuccess}
        onCancel={mockOnCancel}
      />,
    );

    await waitFor(() => {
      expect(screen.getByDisplayValue("Zainab Bibi")).toBeInTheDocument();
      expect(screen.getByDisplayValue("03001122334")).toBeInTheDocument();
      expect(screen.getByRole("radio", { name: /^female$/i })).toBeChecked();
    });
  });

  it("submits updated demographics with version lock", async () => {
    const user = userEvent.setup();
    render(
      <PatientEditScreen
        patientId="p-200"
        service={mockService}
        onSuccess={mockOnSuccess}
        onCancel={mockOnCancel}
      />,
    );

    await waitFor(() => {
      expect(screen.getByDisplayValue("Zainab Bibi")).toBeInTheDocument();
    });

    const nameInput = screen.getByLabelText(/full name/i);
    await user.clear(nameInput);
    await user.type(nameInput, "Zainab Tariq");

    const saveBtn = screen.getByRole("button", { name: /save changes/i });
    await user.click(saveBtn);

    await waitFor(() => {
      expect(mockService.updatePatient).toHaveBeenCalledWith(
        "p-200",
        expect.objectContaining({
          name: "Zainab Tariq",
          phone: "03001122334",
          sex: "F",
        }),
        "2026-10-20T10:00:00Z",
      );
      expect(mockOnSuccess).toHaveBeenCalledTimes(1);
    });
  });

  describe("WhatsApp number", () => {
    const withWhatsapp: PatientDetail = {
      ...mockPatient,
      contacts: [
        {
          id: "c-1",
          kind: "whatsapp",
          value: "03009998877",
          is_primary: true,
          created_at: "2026-02-01T10:00:00Z",
        },
      ],
      consents: [
        {
          id: "s-1",
          channel: "whatsapp",
          granted_at: "2026-02-01T10:00:00Z",
          granted_by: "u-1",
          revoked_at: null,
        },
      ],
    };

    const open = async () => {
      mockService.getPatient = vi.fn().mockResolvedValue(withWhatsapp);
      render(<PatientEditScreen patientId="p-200" service={mockService} />);
      return screen.findByLabelText("WhatsApp number");
    };
    const save = async () => {
      await userEvent.click(
        screen.getByRole("button", { name: /save changes/i }),
      );
      await waitFor(() => expect(mockService.updatePatient).toHaveBeenCalled());
      return vi.mocked(mockService.updatePatient).mock.calls[0]?.[1];
    };

    it("keeps recorded consent when either number is corrected", async () => {
      const input = await open();
      await userEvent.clear(input);
      await userEvent.type(input, "03005554433");
      const phone = screen.getByLabelText(/phone number/i);
      await userEvent.clear(phone);
      await userEvent.type(phone, "03005554422");
      expect(screen.getByRole("checkbox")).toBeChecked();
      const sent = await save();
      expect(sent).toMatchObject({
        whatsapp_number: "03005554433",
        phone: "03005554422",
      });
      expect(sent).not.toHaveProperty("consent_reports");
    });

    it("withdraws consent only when staff untick it", async () => {
      await open();
      await userEvent.click(screen.getByRole("checkbox"));
      const sent = await save();
      expect(sent).toMatchObject({ consent_reports: false });
      expect(sent).not.toHaveProperty("whatsapp_number");
    });

    it("removes the number", async () => {
      await open();
      await userEvent.click(
        screen.getByRole("button", { name: "Remove number" }),
      );
      expect(await save()).toMatchObject({ whatsapp_number: null });
    });

    it("leaves number and consent out of an unrelated save", async () => {
      await open();
      const sent = await save();
      expect(sent).not.toHaveProperty("whatsapp_number");
      expect(sent).not.toHaveProperty("consent_reports");
    });
  });
});
