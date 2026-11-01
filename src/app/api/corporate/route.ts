import { NextRequest, NextResponse } from 'next/server';
import { createClient } from '@/lib/supabase/server';
import { getSessionUser } from '@/lib/auth';
import { isSmtpConfigured, sendSmtpMail } from '@/lib/email/smtp';
import { z } from 'zod';

const corporateInquirySchema = z.object({
  company_name: z.string().trim().min(2, 'Company name is required'),
  contact_person: z.string().trim().min(2, 'Contact person is required'),
  email: z.string().trim().email('Please enter a valid business email'),
  phone: z.string().trim().min(10, 'Please enter a valid contact phone number'),
  quantity: z.number().int().min(5, 'Minimum corporate order quantity is 5 hampers').default(50),
  budget_range: z.string().optional().default('₹3,000 - ₹5,000 per hamper'),
  occasion: z.string().optional().default('Corporate Appreciation'),
  delivery_locations: z.string().optional().default('Pan-India Single/Multi-Location'),
  customization_requirements: z.string().optional(),
  expected_delivery_date: z.string().optional(),
});

const inquiryStatuses = ['new', 'contacted', 'proposal_sent', 'confirmed', 'closed'] as const;
const statusLabels: Record<(typeof inquiryStatuses)[number], string> = {
  new: 'New lead',
  contacted: 'Contacted',
  proposal_sent: 'Proposal sent',
  confirmed: 'Confirmed',
  closed: 'Archived',
};

function publicFollowUpMessage(referenceCode: string, confirmationSent: boolean) {
  const base = `Your corporate gifting inquiry ${referenceCode} has been saved. Our team will follow up.`;
  return confirmationSent ? `${base} A confirmation email is on its way.` : `${base} Email confirmation is temporarily unavailable.`;
}

export async function POST(request: NextRequest) {
  try {
    const body = await request.json();
    const validated = corporateInquirySchema.parse({
      ...body,
      quantity: typeof body.quantity === 'string' ? Number.parseInt(body.quantity, 10) : body.quantity,
    });

    const year = new Date().getFullYear();
    const referenceCode = `CORP-${year}-${Date.now().toString(36).slice(-6).toUpperCase()}-${Math.floor(1000 + Math.random() * 9000)}`;
    const inquiry = {
      reference_code: referenceCode,
      company_name: validated.company_name,
      contact_person: validated.contact_person,
      email: validated.email,
      phone: validated.phone,
      quantity: validated.quantity,
      budget_range: validated.budget_range,
      occasion: validated.occasion,
      delivery_locations: validated.delivery_locations,
      customization_requirements: validated.customization_requirements || null,
      expected_delivery_date: validated.expected_delivery_date || null,
      status: 'new',
    };

    const supabase = createClient();
    const { error } = await supabase.from('corporate_inquiries').insert(inquiry);
    if (error) {
      console.error('Corporate inquiry could not be saved:', error.message);
      return NextResponse.json({ success: false, error: 'The inquiry could not be saved. Please try again.' }, { status: 500 });
    }

    let confirmationSent = false;
    let notificationSent = false;
    if (isSmtpConfigured()) {
      const notificationAddress = process.env.CORPORATE_NOTIFICATION_EMAIL?.trim() || process.env.SMTP_USER?.trim() || '';
      const inquiryDetails = [
        `Reference: ${referenceCode}`,
        `Company: ${validated.company_name}`,
        `Contact: ${validated.contact_person}`,
        `Email: ${validated.email}`,
        `Phone: ${validated.phone}`,
        `Quantity: ${validated.quantity}`,
        `Budget: ${validated.budget_range}`,
        `Occasion: ${validated.occasion}`,
        `Delivery locations: ${validated.delivery_locations}`,
        `Expected delivery: ${validated.expected_delivery_date || 'Flexible'}`,
        `Customization: ${validated.customization_requirements || 'None provided'}`,
      ].join('\n');

      const [customerResult, adminResult] = await Promise.allSettled([
        sendSmtpMail({
          to: validated.email,
          subject: `Corporate gifting inquiry received · ${referenceCode}`,
          text: `Hello ${validated.contact_person},\n\n${publicFollowUpMessage(referenceCode, true)}\n\nWe have recorded your request and will contact you about the details.\n\n${inquiryDetails}\n\nKawaiora Corporate Gifting`,
        }),
        notificationAddress
          ? sendSmtpMail({ to: notificationAddress, subject: `New corporate inquiry · ${referenceCode}`, text: inquiryDetails })
          : Promise.resolve(false),
      ]);
      confirmationSent = customerResult.status === 'fulfilled' && customerResult.value;
      notificationSent = adminResult.status === 'fulfilled' && adminResult.value;
      if (customerResult.status === 'rejected' || adminResult.status === 'rejected') {
        console.error('Corporate inquiry email delivery failed.');
      }
    }

    return NextResponse.json({
      success: true,
      reference_code: referenceCode,
      confirmation_sent: confirmationSent,
      notification_sent: notificationSent,
      message: publicFollowUpMessage(referenceCode, confirmationSent),
    });
  } catch (error) {
    if (error instanceof z.ZodError) {
      return NextResponse.json(
        { success: false, error: error.errors[0]?.message || 'Invalid form submission' },
        { status: 400 }
      );
    }
    console.error('Corporate inquiry error:', error);
    return NextResponse.json(
      { success: false, error: 'Failed to submit inquiry. Please try again or email corporate@kawaiora.com' },
      { status: 500 }
    );
  }
}

export async function GET() {
  try {
    const user = await getSessionUser();
    if (!user || user.role !== 'admin') {
      return NextResponse.json({ success: false, error: 'Unauthorized' }, { status: 401 });
    }

    const supabase = createClient();
    const { data, error } = await supabase
      .from('corporate_inquiries')
      .select('*')
      .order('created_at', { ascending: false });
    if (error) return NextResponse.json({ success: false, error: error.message }, { status: 500 });

    return NextResponse.json({ success: true, data: data || [], total: (data || []).length });
  } catch (error) {
    return NextResponse.json({ success: false, error: error instanceof Error ? error.message : 'Failed to load inquiries' }, { status: 500 });
  }
}

export async function PATCH(request: NextRequest) {
  try {
    const user = await getSessionUser();
    if (!user || user.role !== 'admin') {
      return NextResponse.json({ success: false, error: 'Unauthorized' }, { status: 401 });
    }

    const body = await request.json();
    const id = String(body.id || '').trim();
    const status = body.status === undefined ? undefined : z.enum(inquiryStatuses).parse(body.status);
    const notes = body.notes === undefined ? undefined : String(body.notes);
    if (!id) return NextResponse.json({ success: false, error: 'Inquiry ID is required' }, { status: 400 });
    if (status === undefined && notes === undefined) {
      return NextResponse.json({ success: false, error: 'There are no changes to save' }, { status: 400 });
    }

    const supabase = createClient();
    const updatePayload: Record<string, unknown> = {};
    if (status !== undefined) updatePayload.status = status;
    if (notes !== undefined) updatePayload.notes = notes;

    const { data, error } = await supabase
      .from('corporate_inquiries')
      .update(updatePayload)
      .eq('id', id)
      .select('*')
      .single();
    if (error) return NextResponse.json({ success: false, error: error.message }, { status: 500 });

    let statusEmailSent = false;
    if (status && isSmtpConfigured() && data.email) {
      try {
        statusEmailSent = await sendSmtpMail({
          to: data.email,
          subject: `Corporate gifting inquiry update · ${data.reference_code}`,
          text: `Hello ${data.contact_person},\n\nThe status of your corporate gifting inquiry ${data.reference_code} is now: ${statusLabels[status]}. Our team will follow up with you about the next steps.\n\nKawaiora Corporate Gifting`,
        });
      } catch {
        console.error('Corporate status email delivery failed.');
      }
    }

    return NextResponse.json({
      success: true,
      message: 'Corporate lead status updated successfully',
      status_email_sent: statusEmailSent,
      data,
    });
  } catch (error) {
    if (error instanceof z.ZodError) {
      return NextResponse.json({ success: false, error: error.errors[0]?.message || 'Invalid status' }, { status: 400 });
    }
    return NextResponse.json({ success: false, error: error instanceof Error ? error.message : 'Failed to update inquiry' }, { status: 500 });
  }
}
