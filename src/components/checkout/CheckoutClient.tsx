'use client';

import React, { useState, useEffect, useCallback, useRef } from 'react';

declare global {
  interface Window {
    Razorpay: new (options: any) => {
      open: () => void;
      on: (event: string, callback: (response: any) => void) => void;
    };
  }
}
import { useRouter } from 'next/navigation';
import Link from 'next/link';
import { ChevronRight, MapPin, User, Mail, Phone, Truck, Calendar, Clock, CreditCard, Gift, Sparkles, ArrowLeft, ArrowRight, CheckCircle2, XCircle, Loader2, Smartphone, Building2, Banknote } from 'lucide-react';
import { cn, formatCurrency } from '@/lib/utils';
import { Button } from '@/components/ui/Button';
import { Card } from '@/components/ui/Card';
import { Badge } from '@/components/ui/Badge';
import { Input } from '@/components/ui/Input';
import { Select } from '@/components/ui/Input';
import { Textarea } from '@/components/ui/Input';
import { useCart, CartItem } from '@/hooks/useCart';
import { useBrand } from '@/hooks/useBrand';
import { useSiteImages } from '@/context/SiteImagesContext';
import { Address } from '@/types';
import toast from 'react-hot-toast';

const STATES = [
  'Andhra Pradesh', 'Arunachal Pradesh', 'Assam', 'Bihar', 'Chhattisgarh',
  'Goa', 'Gujarat', 'Haryana', 'Himachal Pradesh', 'Jharkhand',
  'Karnataka', 'Kerala', 'Madhya Pradesh', 'Maharashtra', 'Manipur',
  'Meghalaya', 'Mizoram', 'Nagaland', 'Odisha', 'Punjab',
  'Rajasthan', 'Sikkim', 'Tamil Nadu', 'Telangana', 'Tripura',
  'Uttar Pradesh', 'Uttarakhand', 'West Bengal',
  'Andaman and Nicobar Islands', 'Chandigarh', 'Dadra and Nagar Haveli and Daman and Diu',
  'Delhi', 'Jammu and Kashmir', 'Ladakh', 'Lakshadweep', 'Puducherry'
];

interface DeliverySlotUI {
  id: string;
  label: string;
}

const DELIVERY_SLOTS: DeliverySlotUI[] = [
  { id: 'morning', label: 'Morning (9 AM - 12 PM)' },
  { id: 'afternoon', label: 'Afternoon (12 PM - 4 PM)' },
  { id: 'evening', label: 'Evening (4 PM - 8 PM)' },
];

interface AddressFormData {
  full_name: string;
  phone: string;
  email: string;
  address_line_1: string;
  address_line_2: string;
  city: string;
  state: string;
  pincode: string;
  landmark: string;
  is_default: boolean;
}

export function CheckoutClient() {
  const router = useRouter();
  const { brand } = useBrand();
  const { config: siteImages } = useSiteImages();
  const { cart, loading, refreshCart, clearCart } = useCart();
  const [discount, setDiscount] = useState<{ code: string; percent: number } | null>(null);

  const [step, setStep] = useState(1); // 1: Address, 2: Delivery, 3: Payment
  const [addresses, setAddresses] = useState<Address[]>([]);
  const [selectedAddressId, setSelectedAddressId] = useState<string | null>(null);
  const [showAddressForm, setShowAddressForm] = useState(false);
  const [editingAddress, setEditingAddress] = useState<Address | null>(null);
  const [deliveryDate, setDeliveryDate] = useState('');
  const [deliverySlot, setDeliverySlot] = useState('morning');
  const [serviceable, setServiceable] = useState<{ serviceable: boolean; message: string } | null>(null);
  const [checkingServiceability, setCheckingServiceability] = useState(false);
  const [checkingPincode, setCheckingPincode] = useState(false);
  const [giftMessage, setGiftMessage] = useState('');
  const [packagingType, setPackagingType] = useState('standard');
  const [paymentMethod, setPaymentMethod] = useState<'razorpay'>('razorpay');
  const [accountEmail, setAccountEmail] = useState('');

  // Address form state with empty default (no fake dummy data)
  const [addressForm, setAddressForm] = useState<AddressFormData>({
    full_name: '',
    phone: '',
    email: '',
    address_line_1: '',
    address_line_2: '',
    city: '',
    state: '',
    pincode: '',
    landmark: '',
    is_default: true,
  });
  const [formErrors, setFormErrors] = useState<Record<string, string>>({});

  const validateAddressForm = (data: AddressFormData) => {
    const errs: Record<string, string> = {};

    const cleanName = data.full_name.trim();
    if (!cleanName) {
      errs.full_name = 'Full name is required for order delivery';
    } else if (cleanName.length < 3) {
      errs.full_name = 'Name must be at least 3 characters long';
    } else if (!/^[a-zA-Z\s.'-]+$/.test(cleanName)) {
      errs.full_name = 'Please enter a valid personal name (letters and spaces)';
    }

    const cleanPhone = data.phone.replace(/[\s\-\+]/g, '').replace(/^91/, '').replace(/^0/, '');
    if (!cleanPhone) {
      errs.phone = 'Mobile number is required for dispatch & OTP';
    } else if (!/^[6-9]\d{9}$/.test(cleanPhone)) {
      errs.phone = 'Enter a valid 10-digit Indian mobile number (e.g. 9876543210)';
    }

    const cleanEmail = data.email.trim();
    if (!cleanEmail) {
      errs.email = 'Email address is required for order invoice & tracking';
    } else if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanEmail)) {
      errs.email = 'Please enter a valid email address';
    }

    const cleanLine1 = data.address_line_1.trim();
    if (!cleanLine1) {
      errs.address_line_1 = 'House, Flat or Building name is required';
    } else if (cleanLine1.length < 4) {
      errs.address_line_1 = 'Please provide detailed house / building details';
    }

    const cleanLine2 = data.address_line_2.trim();
    if (!cleanLine2) {
      errs.address_line_2 = 'Street, Area, Colony or Road is required';
    } else if (cleanLine2.length < 3) {
      errs.address_line_2 = 'Please provide detailed street or area details';
    }

    const cleanCity = data.city.trim();
    if (!cleanCity) {
      errs.city = 'City or District is required';
    } else if (cleanCity.length < 2) {
      errs.city = 'Please enter a valid city name';
    }

    if (!data.state) {
      errs.state = 'Please select a State / Union Territory';
    }

    const cleanPincode = data.pincode.trim();
    if (!cleanPincode) {
      errs.pincode = 'PIN Code is required';
    } else if (!/^[1-9][0-9]{5}$/.test(cleanPincode)) {
      errs.pincode = 'Enter a valid 6-digit Indian PIN Code (e.g. 400050)';
    }

    return errs;
  };

  useEffect(() => {
    refreshCart();
    fetchAddresses();

    // Autofill actual customer credentials from authenticated profile if logged in
    fetch('/api/auth/me')
      .then((res) => res.json())
      .then((meData) => {
        if (meData.success && (meData.data || meData.user)) {
          const u = meData.data || meData.user;
          if (u.email) setAccountEmail(u.email);
          setAddressForm((prev) => ({
            ...prev,
            full_name: prev.full_name || u.full_name || u.name || '',
            email: prev.email || u.email || '',
            phone: prev.phone || u.phone || '',
          }));
        }
      })
      .catch(() => {});

    try {
      const stored = localStorage.getItem('kawaiora_discount');
      if (stored) {
        setDiscount(JSON.parse(stored));
      }
    } catch {}

    if (!deliveryDate) {
      const d = new Date();
      d.setDate(d.getDate() + 2);
      setDeliveryDate(d.toISOString().split('T')[0]);
    }
  }, [refreshCart]);

  const fetchAddresses = async () => {
    try {
      const response = await fetch('/api/addresses');
      if (response.ok) {
        const data = await response.json();
        if (data.success) {
          setAddresses(data.data);
          if (data.data.length > 0 && !selectedAddressId) {
            setSelectedAddressId(data.data.find((a: Address) => a.is_default)?.id || data.data[0].id);
          } else if (data.data.length === 0) {
            setShowAddressForm(true);
          }
        }
      }
    } catch (error) {
      console.error('Failed to fetch addresses:', error);
    }
  };

  const verifyPincode = async (pincode: string) => {
    const response = await fetch(`/api/delivery/check?pincode=${encodeURIComponent(pincode)}`);
    const result = await response.json();
    if (!response.ok || !result.valid) throw new Error(result.message || 'This PIN code could not be verified.');
    if (!result.serviceable) throw new Error(result.message || 'Delivery is not available at this PIN code.');
    return result;
  };

  const handleAddressSubmit = async (e?: React.FormEvent) => {
    if (e) e.preventDefault();

    const cleanPincode = addressForm.pincode.trim();
    if (!/^[1-9][0-9]{5}$/.test(cleanPincode)) {
      setFormErrors({ ...validateAddressForm(addressForm), pincode: 'Enter a valid 6-digit Indian PIN code.' });
      toast.error('Please enter a valid delivery PIN code.');
      return false;
    }

    setCheckingPincode(true);
    let verifiedAddress = addressForm;
    try {
      const postal = await verifyPincode(cleanPincode);
      verifiedAddress = {
        ...addressForm,
        city: postal.zone?.city || addressForm.city,
        state: postal.zone?.state || addressForm.state,
      };
      setAddressForm(verifiedAddress);
      setServiceable({ serviceable: true, message: postal.message });
    } catch (error) {
      const message = error instanceof Error ? error.message : 'This PIN code could not be verified.';
      setFormErrors({ ...validateAddressForm(addressForm), pincode: message });
      setServiceable({ serviceable: false, message });
      toast.error(message);
      return false;
    } finally {
      setCheckingPincode(false);
    }

    const errors = validateAddressForm(verifiedAddress);
    if (Object.keys(errors).length > 0) {
      setFormErrors(errors);
      toast.error('Please complete all required customer and delivery details.');
      return false;
    }
    setFormErrors({});
    
    try {
      const url = editingAddress ? `/api/addresses/${editingAddress.id}` : '/api/addresses';
      const method = editingAddress ? 'PATCH' : 'POST';
      
      const response = await fetch(url, {
        method,
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(verifiedAddress),
      });

      if (response.ok) {
        const data = await response.json();
        setShowAddressForm(false);
        setEditingAddress(null);
        if (data.data?.id) {
          setSelectedAddressId(data.data.id);
        }
        fetchAddresses();
        toast.success('Address and customer details verified & saved!');
        return true;
      } else {
        const data = await response.json().catch(() => ({}));
        throw new Error(data.error || 'Could not save this address. Please try again.');
      }
    } catch (error) {
      console.error('Failed to save address:', error);
      toast.error('Could not save address. Please try again.');
      return false;
    }
  };

  const handleDeleteAddress = async (id: string) => {
    if (!confirm('Are you sure you want to delete this address?')) return;
    
    try {
      const response = await fetch(`/api/addresses/${id}`, { method: 'DELETE' });
      if (response.ok) {
        fetchAddresses();
        if (selectedAddressId === id) {
          setSelectedAddressId(null);
        }
      }
    } catch (error) {
      console.error('Failed to delete address:', error);
    }
  };

  const handleSetDefaultAddress = async (id: string) => {
    try {
      const response = await fetch(`/api/addresses/${id}/default`, { method: 'POST' });
      if (response.ok) {
        fetchAddresses();
      }
    } catch (error) {
      console.error('Failed to set default address:', error);
    }
  };

  const checkServiceability = async () => {
    const address = addresses.find(a => a.id === selectedAddressId);
    if (!address) return;

    setCheckingServiceability(true);
    try {
      const data = await verifyPincode(address.postal_code);
      setServiceable({ serviceable: true, message: data.message });
    } catch (error) {
      const message = error instanceof Error ? error.message : 'Could not verify delivery for this address.';
      setServiceable({ serviceable: false, message });
    } finally {
      setCheckingServiceability(false);
    }
  };

  useEffect(() => {
    if (selectedAddressId) {
      checkServiceability();
    }
  }, [selectedAddressId]);

  const resetAddressForm = () => {
    setAddressForm({
      full_name: '',
      phone: '',
      email: accountEmail || '',
      address_line_1: '',
      address_line_2: '',
      city: '',
      state: '',
      pincode: '',
      landmark: '',
      is_default: false,
    });
  };

  const handleEditAddress = (address: Address) => {
    setEditingAddress(address);
    setAddressForm({
      full_name: address.name,
      phone: address.phone,
      email: addressForm.email || accountEmail || '',
      address_line_1: address.address_line_1,
      address_line_2: address.address_line_2 || '',
      city: address.city,
      state: address.state,
      pincode: address.postal_code,
      landmark: address.landmark || '',
      is_default: address.is_default,
    });
    setShowAddressForm(true);
  };

  const handleAddNewAddress = () => {
    setEditingAddress(null);
    resetAddressForm();
    setShowAddressForm(true);
  };

  const getMinDeliveryDate = () => {
    const tomorrow = new Date();
    tomorrow.setDate(tomorrow.getDate() + 1);
    return tomorrow.toISOString().split('T')[0];
  };

  const getMaxDeliveryDate = () => {
    const maxDate = new Date();
    maxDate.setDate(maxDate.getDate() + 14);
    return maxDate.toISOString().split('T')[0];
  };

  const formatDate = (dateStr: string) => {
    const date = new Date(dateStr);
    return date.toLocaleDateString('en-IN', {
      weekday: 'short',
      day: 'numeric',
      month: 'short',
    });
  };

  const subtotal = cart.items.reduce((sum, item) => {
    const price = item.custom_hamper?.total_price ?? item.product?.price ?? item.price_at_add ?? 0;
    return sum + price * item.quantity;
  }, 0);

  const discountAmount = discount ? Math.round((subtotal * discount.percent) / 100) : 0;
  const freeDeliveryThreshold = Math.max(1, Number(siteImages.store_settings.free_shipping_threshold) || 1999);
  const shipping = (subtotal >= freeDeliveryThreshold || subtotal <= 10) ? 0 : 99;
  const packagingFee = packagingType === 'premium' ? 99 : packagingType === 'luxury' ? 199 : 0;
  const total = Math.max(0, subtotal - discountAmount + shipping + packagingFee);

  const selectedAddress: Address | undefined = addresses.find(a => a.id === selectedAddressId) || addresses[0];

  const [isProcessingPayment, setIsProcessingPayment] = useState(false);

  const loadRazorpayScript = useCallback((): Promise<boolean> => {
    return new Promise((resolve) => {
      if (typeof window === 'undefined') {
        resolve(false);
        return;
      }
      if (window.Razorpay) {
        resolve(true);
        return;
      }
      const script = document.createElement('script');
      script.src = 'https://checkout.razorpay.com/v1/checkout.js';
      script.onload = () => resolve(true);
      script.onerror = () => resolve(false);
      document.body.appendChild(script);
    });
  }, []);


  const handlePlaceOrder = async (chosenPaymentMethod: string = 'upi') => {
    if (isProcessingPayment) return;
    setIsProcessingPayment(true);

    try {
      const customerName = (addressForm.full_name || selectedAddress?.name || (selectedAddress as any)?.full_name || '').trim();
      const customerEmail = (addressForm.email || (selectedAddress as any)?.email || accountEmail || '').trim();
      const customerPhone = (addressForm.phone || selectedAddress?.phone || '').trim();

      const line1 = (addressForm.address_line_1 || selectedAddress?.address_line_1 || '').trim();
      const line2 = (addressForm.address_line_2 || selectedAddress?.address_line_2 || '').trim();
      const city = (addressForm.city || selectedAddress?.city || '').trim();
      const state = (addressForm.state || selectedAddress?.state || '').trim();
      const pincode = (addressForm.pincode || selectedAddress?.postal_code || '').trim();
      const landmark = (addressForm.landmark || (selectedAddress as any)?.landmark || '').trim();

      // Guard check: strictly ensure complete customer and delivery details exist
      if (!customerName || customerName.length < 3) {
        toast.error('Please enter your full name in the delivery address.');
        setStep(1);
        setShowAddressForm(true);
        setIsProcessingPayment(false);
        return;
      }
      if (!customerEmail || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(customerEmail)) {
        toast.error('Please provide a valid email address for invoice and tracking.');
        setStep(1);
        setShowAddressForm(true);
        setIsProcessingPayment(false);
        return;
      }
      const cleanPhone = customerPhone.replace(/[\s\-\+]/g, '').replace(/^91/, '').replace(/^0/, '');
      if (!cleanPhone || !/^[6-9]\d{9}$/.test(cleanPhone)) {
        toast.error('Please enter a valid 10-digit Indian mobile number for delivery coordination.');
        setStep(1);
        setShowAddressForm(true);
        setIsProcessingPayment(false);
        return;
      }
      if (!line1 || line1.length < 4) {
        toast.error('Please provide your complete house/building address.');
        setStep(1);
        setShowAddressForm(true);
        setIsProcessingPayment(false);
        return;
      }
      if (!city || city.length < 2) {
        toast.error('Please provide your city/district.');
        setStep(1);
        setShowAddressForm(true);
        setIsProcessingPayment(false);
        return;
      }
      if (!state) {
        toast.error('Please select your state.');
        setStep(1);
        setShowAddressForm(true);
        setIsProcessingPayment(false);
        return;
      }
      if (!pincode || !/^[1-9][0-9]{5}$/.test(pincode)) {
        toast.error('Please enter a valid 6-digit PIN code.');
        setStep(1);
        setShowAddressForm(true);
        setIsProcessingPayment(false);
        return;
      }

      try {
        setCheckingPincode(true);
        const postal = await verifyPincode(pincode);
        setServiceable({ serviceable: true, message: postal.message });
      } catch (error) {
        toast.error(error instanceof Error ? error.message : 'This PIN code could not be verified.');
        setStep(1);
        setShowAddressForm(true);
        setIsProcessingPayment(false);
        return;
      } finally {
        setCheckingPincode(false);
      }

      const methodLabel =
        chosenPaymentMethod === 'cod'
          ? 'Cash on Delivery'
          : chosenPaymentMethod === 'card'
          ? 'Card'
          : chosenPaymentMethod === 'netbanking'
          ? 'Net banking'
          : 'UPI';

      // 1. Create order in database
      const orderResponse = await fetch('/api/orders', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          customer_name: customerName,
          customer_email: customerEmail,
          customer_phone: customerPhone,
          subtotal,
          shipping_amount: shipping,
          packaging_amount: packagingFee,
          total_amount: total,
          currency: 'INR',
          payment_method: methodLabel,
          recipient_name: customerName,
          recipient_phone: customerPhone,
          recipient_address: {
            address_line_1: line1,
            address_line_2: line2,
            landmark: landmark,
            city: city,
            state: state,
            postal_code: pincode,
            country: 'India',
          },
          delivery_date: deliveryDate || new Date().toISOString().split('T')[0],
          delivery_slot: deliverySlot || 'morning',
          gift_message: giftMessage || null,
          packaging_type: packagingType,
          notes: `Packaging: ${packagingType} | Channel: ${chosenPaymentMethod}`,
          items: cart.items.map((item) => ({
            id: item.id,
            product_id: item.product_id,
            custom_hamper_id: item.custom_hamper_id,
            name: item.custom_hamper?.name || item.product?.name || 'Custom Hamper',
            quantity: item.quantity,
            price: item.custom_hamper?.total_price ?? item.product?.price ?? item.price_at_add ?? 0,
            total_price: (item.custom_hamper?.total_price ?? item.product?.price ?? item.price_at_add ?? 0) * item.quantity,
            product: item.product,
            custom_hamper: item.custom_hamper,
          })),
        }),
      });

      const orderData = await orderResponse.json();

      if (!orderResponse.ok || !orderData.success) {
        throw new Error(orderData.error || 'Failed to create order');
      }

      const orderId = orderData.data.id;

      // Remember placed order in localStorage for instant access in My Orders
      try {
        const stored = JSON.parse(localStorage.getItem('kawaiora_placed_orders') || '[]');
        const updated = Array.from(new Set([String(orderId), String(orderData.data.order_number), ...stored])).filter(Boolean);
        localStorage.setItem('kawaiora_placed_orders', JSON.stringify(updated.slice(0, 50)));
      } catch {}

      // Special branch for Cash on Delivery (COD) - no Razorpay gateway needed
      if (chosenPaymentMethod === 'cod') {
        toast.success('Order placed successfully via Cash on Delivery!', { duration: 4000 });
        await clearCart();
        router.push(`/orders/${orderId}`);
        setIsProcessingPayment(false);
        return;
      }

      // 2. Create Razorpay order on backend for digital payments
      const rzpOrderResponse = await fetch('/api/payments/razorpay/create-order', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          orderId,
          amount: Math.round(total * 100), // amount in paise
          currency: 'INR',
          receipt: `order_${String(orderId).slice(0, 30)}`,
          notes: {
            order_id: String(orderId),
            customer_name: customerName,
            customer_email: customerEmail,
            payment_channel: chosenPaymentMethod,
          },
        }),
      });

      const rzpOrderData = await rzpOrderResponse.json();

      if (!rzpOrderResponse.ok || !rzpOrderData.success) {
        throw new Error(rzpOrderData.error || 'Failed to initialize payment gateway');
      }

      // 3. Ensure Razorpay checkout script is loaded
      const scriptLoaded = await loadRazorpayScript();
      if (!scriptLoaded) {
        throw new Error('Failed to load secure Razorpay checkout script');
      }

      // 4. Configure Razorpay checkout focusing on user's chosen method
      const sequence =
        chosenPaymentMethod === 'upi'
          ? ['block.upi', 'block.cards']
          : chosenPaymentMethod === 'card'
          ? ['block.cards', 'block.upi']
          : ['block.cards', 'block.upi'];

      const options = {
        key: rzpOrderData.data.key_id,
        amount: rzpOrderData.data.amount,
        currency: rzpOrderData.data.currency || 'INR',
        name: brand.brand_name || 'Kawaiora Hampers',
        description: `Order #${String(orderId).slice(0, 8).toUpperCase()}`,
        image: brand.logo_url || '/images/brand_logo_horizontal.jpg',
        order_id: rzpOrderData.data.order_id,
        prefill: {
          name: customerName,
          email: customerEmail,
          contact: customerPhone,
        },
        notes: {
          order_id: String(orderId),
          store: brand.brand_short_name || 'Kawaiora Hampers',
          channel: chosenPaymentMethod,
        },
        config: {
          display: {
            blocks: {
              upi: {
                name: 'Pay via UPI App',
                instruments: [{ method: 'upi' }],
              },
              cards: {
                name: 'Credit / Debit Cards & Net Banking',
                instruments: [
                  { method: 'card' },
                  { method: 'netbanking' },
                  { method: 'wallet' },
                ],
              },
            },
            sequence,
            preferences: {
              show_default_blocks: true,
            },
          },
        },
        theme: {
          color: '#d97706',
          backdrop_color: 'rgba(15, 23, 42, 0.7)',
        },
        handler: async (response: { razorpay_payment_id: string; razorpay_order_id: string; razorpay_signature: string }) => {
          try {
            toast.loading('Verifying secure payment receipt...', { id: 'rzp-verify' });
            const verifyResponse = await fetch('/api/payments/razorpay/verify', {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({
                razorpay_payment_id: response.razorpay_payment_id,
                razorpay_order_id: response.razorpay_order_id,
                razorpay_signature: response.razorpay_signature,
                order_id: orderId,
              }),
            });

            const verifyData = await verifyResponse.json();
            toast.dismiss('rzp-verify');

            if (verifyResponse.ok && verifyData.success) {
              toast.success('Payment verified! Generating official receipt...', { duration: 4000 });
              await clearCart();
              router.push(`/orders/${orderId}`);
            } else {
              toast.error(verifyData.error || 'Payment verification failed');
            }
          } catch (error) {
            toast.dismiss('rzp-verify');
            console.error('Payment verification error:', error);
            toast.error('Payment verification error');
          } finally {
            setIsProcessingPayment(false);
          }
        },
        modal: {
          ondismiss: () => {
            setIsProcessingPayment(false);
            toast.error('Payment window closed');
          },
        },
      };

      const rzp = new (window as any).Razorpay(options);
      rzp.on('payment.failed', (response: { error: { code: string; description: string; reason: string } }) => {
        console.error('Payment failed:', response.error);
        toast.error(response.error.description || 'Payment failed');
        setIsProcessingPayment(false);
      });
      rzp.open();
    } catch (error) {
      console.error('Place order error:', error);
      toast.error(error instanceof Error ? error.message : 'Failed to process order');
      setIsProcessingPayment(false);
    }
  };

  if (loading && cart.items.length === 0) {
    return (
      <div className="min-h-[60vh] flex items-center justify-center bg-slate-50 dark:bg-slate-950">
        <div className="w-12 h-12 border-4 border-amber-500 border-t-transparent rounded-full animate-spin"></div>
      </div>
    );
  }

  if (cart.items.length === 0) {
    return (
      <div className="min-h-[60vh] flex items-center justify-center bg-slate-50 dark:bg-slate-950">
        <Card variant="glass" padding="lg" className="text-center max-w-md mx-auto">
          <div className="w-16 h-16 bg-slate-100 dark:bg-slate-800 rounded-full flex items-center justify-center mx-auto mb-4">
            <Gift className="w-8 h-8 text-slate-400" />
          </div>
          <h2 className="text-xl font-bold text-slate-900 dark:text-white mb-2">Cart is empty</h2>
          <p className="text-slate-600 dark:text-slate-400 mb-6">Add some items to your cart before checking out.</p>
          <Link href="/shop">
            <Button size="lg" rightIcon={<ArrowRight className="w-4 h-4" />}>
              Continue Shopping
            </Button>
          </Link>
        </Card>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-slate-50 dark:bg-slate-950 py-8">
      <div className="container-custom px-4">
        {/* Progress Steps */}
        <div className="mb-8">
          <div className="flex items-center">
            {[
              { num: 1, label: 'Address', icon: MapPin },
              { num: 2, label: 'Delivery', icon: Truck },
              { num: 3, label: 'Payment', icon: CreditCard },
            ].map((s, i) => (
              <React.Fragment key={s.num}>
                <div className="flex items-center">
                  <div className={cn(
                    'w-10 h-10 rounded-full flex items-center justify-center text-sm font-bold transition-all',
                    step > s.num
                      ? 'bg-emerald-500 text-white'
                      : step === s.num
                      ? 'bg-amber-500 text-white'
                      : 'bg-slate-200 dark:bg-slate-700 text-slate-400 dark:text-slate-500'
                  )}>
                    {step > s.num ? <CheckCircle2 className="w-5 h-5" /> : s.num}
                  </div>
                  <span className={cn(
                    'ml-2 text-sm font-medium hidden sm:block',
                    step >= s.num ? 'text-amber-600 dark:text-amber-400' : 'text-slate-500 dark:text-slate-400'
                  )}>
                    {s.label}
                  </span>
                </div>
                {i < 2 && (
                  <div className={cn(
                    'flex-1 h-1 mx-2',
                    step > s.num + 1 ? 'bg-emerald-500' : 'bg-slate-200 dark:bg-slate-700'
                  )} />
                )}
              </React.Fragment>
            ))}
          </div>
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-3 gap-8">
          {/* Left: Form Steps */}
          <div className="lg:col-span-2 space-y-6">
            {/* Step 1: Address */}
            {step === 1 && (
              <CheckoutStep title="Shipping Address" description="Where should we deliver your order?" icon={MapPin}>
                <AddressSection
                  addresses={addresses}
                  selectedAddressId={selectedAddressId}
                  onSelectAddress={setSelectedAddressId}
                  onAddNew={handleAddNewAddress}
                  onEdit={handleEditAddress}
                  onDelete={handleDeleteAddress}
                  onSetDefault={handleSetDefaultAddress}
                  showForm={showAddressForm}
                  onCloseForm={() => { setShowAddressForm(false); setEditingAddress(null); }}
                  addressForm={addressForm}
                  onFormChange={setAddressForm}
                  onFormSubmit={handleAddressSubmit}
                  editingAddress={editingAddress}
                  formErrors={formErrors}
                />
                
                <div className="flex justify-end mt-6">
                  <Button
                    onClick={async () => {
                      if (showAddressForm) {
                        const saved = await handleAddressSubmit();
                        if (saved) setStep(2);
                        return;
                      }
                      if (!selectedAddressId) {
                        setShowAddressForm(true);
                        toast.error('Please enter and save your delivery details.');
                        return;
                      }
                      setStep(2);
                    }}
                    rightIcon={<ArrowRight className="w-4 h-4" />}
                  >
                    Continue to Delivery
                  </Button>
                </div>
              </CheckoutStep>
            )}

            {/* Step 2: Delivery */}
            {step === 2 && (
              <CheckoutStep title="Delivery Options" description="Choose when and how you'd like your order delivered" icon={Truck}>
                <DeliverySection
                  selectedAddress={selectedAddress}
                  deliveryDate={deliveryDate}
                  onDeliveryDateChange={setDeliveryDate}
                  deliverySlot={deliverySlot}
                  onDeliverySlotChange={setDeliverySlot}
                  deliverySlots={DELIVERY_SLOTS}
                  minDate={getMinDeliveryDate()}
                  maxDate={getMaxDeliveryDate()}
                  formatDate={formatDate}
                  serviceable={serviceable}
                  checkingServiceability={checkingServiceability}
                  giftMessage={giftMessage}
                  onGiftMessageChange={setGiftMessage}
                  packagingType={packagingType}
                  onPackagingTypeChange={setPackagingType}
                />

                <div className="flex justify-between mt-6">
                  <Button variant="secondary" onClick={() => setStep(1)} leftIcon={<ArrowLeft className="w-4 h-4" />}>
                    Back
                  </Button>
                  <Button
                    onClick={() => {
                      if (!deliveryDate || !deliverySlot) {
                        alert('Please select a delivery date and time slot');
                        return;
                      }
                      if (serviceable && serviceable.serviceable === false) {
                        alert('Delivery is not available to this pincode');
                        return;
                      }
                      setStep(3);
                    }}
                    rightIcon={<ArrowRight className="w-4 h-4" />}
                    disabled={!deliveryDate || !deliverySlot || (serviceable?.serviceable === false)}
                  >
                    Continue to Payment
                  </Button>
                </div>
              </CheckoutStep>
            )}

            {/* Step 3: Payment */}
            {step === 3 && (
              <CheckoutStep title="Payment" description="Pay securely via Razorpay (UPI, Cards, Net Banking)" icon={CreditCard}>
                <PaymentSection
                  subtotal={subtotal}
                  shipping={shipping}
                  packagingFee={packagingFee}
                  total={total}
                  onBack={() => setStep(2)}
                  onPlaceOrder={handlePlaceOrder}
                  isProcessing={isProcessingPayment}
                />
              </CheckoutStep>
            )}
          </div>

          {/* Right: Order Summary */}
          <div className="lg:col-span-1">
            <OrderSummary
              items={cart.items}
              subtotal={subtotal}
              shipping={shipping}
              packagingFee={packagingFee}
              total={total}
              selectedAddress={selectedAddress}
              deliveryDate={deliveryDate}
              deliverySlot={deliverySlot}
              formatDate={formatDate}
              giftMessage={giftMessage}
              packagingType={packagingType}
            />
          </div>
        </div>
      </div>
    </div>
  );
}

function CheckoutStep({ title, description, icon: Icon, children }: { title: string; description: string; icon: React.ComponentType<{ className?: string }>; children: React.ReactNode }) {
  return (
    <Card variant="elevated" padding="lg">
      <div className="flex items-start gap-4 mb-6">
        <div className="w-12 h-12 bg-amber-100 dark:bg-amber-900/30 rounded-xl flex items-center justify-center flex-shrink-0">
          <Icon className="w-6 h-6 text-amber-600 dark:text-amber-400" />
        </div>
        <div>
          <h2 className="text-xl font-bold text-slate-900 dark:text-white">{title}</h2>
          <p className="text-slate-600 dark:text-slate-400 mt-1">{description}</p>
        </div>
      </div>
      {children}
    </Card>
  );
}

function AddressSection({
  addresses,
  selectedAddressId,
  onSelectAddress,
  onAddNew,
  onEdit,
  onDelete,
  onSetDefault,
  showForm,
  onCloseForm,
  addressForm,
  onFormChange,
  onFormSubmit,
  editingAddress,
  formErrors = {},
}: {
  addresses: Address[];
  selectedAddressId: string | null;
  onSelectAddress: (id: string) => void;
  onAddNew: () => void;
  onEdit: (address: Address) => void;
  onDelete: (id: string) => void;
  onSetDefault: (id: string) => void;
  showForm: boolean;
  onCloseForm: () => void;
  addressForm: AddressFormData;
  onFormChange: React.Dispatch<React.SetStateAction<AddressFormData>>;
  onFormSubmit: (e: React.FormEvent) => void;
  editingAddress: Address | null;
  formErrors?: Record<string, string>;
}) {
  if (showForm) {
    return (
      <form onSubmit={onFormSubmit} className="space-y-4">
        <div className="flex items-center justify-between pb-3 border-b border-slate-100 dark:border-slate-800">
          <div>
            <h3 className="font-bold text-slate-900 dark:text-white text-base">
              {editingAddress ? 'Update Delivery & Customer Details' : 'Customer & Delivery Information'}
            </h3>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
              Please provide complete details so the admin and courier team can deliver on schedule.
            </p>
          </div>
          {addresses.length > 0 && (
            <button type="button" onClick={onCloseForm} className="text-slate-500 hover:text-rose-500 p-1">
              <XCircle className="w-5 h-5" />
            </button>
          )}
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <Input
            label="Full Name *"
            placeholder="e.g. Ananya Roy"
            value={addressForm.full_name}
            onChange={(e) => onFormChange({...addressForm, full_name: e.target.value})}
            error={formErrors.full_name}
            required
          />
          <Input
            label="Phone Number *"
            placeholder="10-digit mobile number"
            value={addressForm.phone}
            onChange={(e) => onFormChange({...addressForm, phone: e.target.value})}
            error={formErrors.phone}
            helperText="10-digit Indian mobile number for delivery OTP"
            type="tel"
            maxLength={13}
            required
          />
        </div>

        <Input
          label="Email Address *"
          placeholder="your.name@example.com"
          value={addressForm.email}
          onChange={(e) => onFormChange({...addressForm, email: e.target.value})}
          error={formErrors.email}
          helperText="Order confirmation, tracking updates & digital invoice will be sent here"
          type="email"
          required
        />

        <Input
          label="House / Flat / Floor / Building Name *"
          placeholder="e.g. Flat 402, Royal Palms, Block B"
          value={addressForm.address_line_1}
          onChange={(e) => onFormChange({...addressForm, address_line_1: e.target.value})}
          error={formErrors.address_line_1}
          required
        />

        <Input
          label="Street / Colony / Locality / Road *"
          placeholder="e.g. Hill Road, Bandra West"
          value={addressForm.address_line_2}
          onChange={(e) => onFormChange({...addressForm, address_line_2: e.target.value})}
          error={formErrors.address_line_2}
          required
        />

        <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
          <Input
            label="City / District *"
            placeholder="e.g. Mumbai"
            value={addressForm.city}
            onChange={(e) => onFormChange({...addressForm, city: e.target.value})}
            error={formErrors.city}
            required
          />
          <Select
            label="State / Union Territory *"
            value={addressForm.state}
            onChange={(e) => onFormChange({...addressForm, state: e.target.value})}
            error={formErrors.state}
            required
            options={STATES.map(s => ({ value: s, label: s }))}
          />
          <Input
            label="PIN Code *"
            value={addressForm.pincode}
            onChange={(e) => onFormChange({...addressForm, pincode: e.target.value.replace(/\D/g, '').slice(0, 6)})}
            placeholder="6-digit PIN"
            maxLength={6}
            error={formErrors.pincode}
            required
          />
        </div>

        <Input
          label="Nearby Landmark (Optional)"
          value={addressForm.landmark}
          onChange={(e) => onFormChange({...addressForm, landmark: e.target.value})}
          placeholder="e.g. Near Bandra Police Station / Opp Metro Station"
        />
        
        <label className="flex items-center gap-2 cursor-pointer pt-1">
          <input
            type="checkbox"
            checked={addressForm.is_default}
            onChange={(e) => onFormChange({...addressForm, is_default: e.target.checked})}
            className="w-4 h-4 rounded border-slate-300 text-amber-500 focus:ring-amber-500"
          />
          <span className="text-xs text-slate-700 dark:text-slate-300">Save as default delivery address for future orders</span>
        </label>

        <div className="flex gap-3 pt-4">
          <Button type="submit" className="flex-1">
            {editingAddress ? 'Update Details' : 'Save Delivery Details'}
          </Button>
          {addresses.length > 0 && (
            <Button type="button" variant="secondary" onClick={onCloseForm}>
              Cancel
            </Button>
          )}
        </div>
      </form>
    );
  }

  return (
    <div className="space-y-4">
      {addresses.length === 0 ? (
        <div className="text-center py-8">
          <p className="text-slate-600 dark:text-slate-400 mb-4">No saved addresses found</p>
          <Button onClick={onAddNew} leftIcon={<MapPin className="w-4 h-4" />}>
            Add New Address
          </Button>
        </div>
      ) : (
        <div className="space-y-3">
          {addresses.map(address => (
            <AddressCard
              key={address.id}
              address={address}
              isSelected={selectedAddressId === address.id}
              onSelect={() => onSelectAddress(address.id)}
              onEdit={() => onEdit(address)}
              onDelete={() => onDelete(address.id)}
              onSetDefault={() => onSetDefault(address.id)}
            />
          ))}
        </div>
      )}

      {addresses.length > 0 && (
        <Button variant="outline" className="w-full mt-4" onClick={onAddNew} leftIcon={<MapPin className="w-4 h-4" />}>
          + Add New Address
        </Button>
      )}
    </div>
  );
}

function AddressCard({
  address,
  isSelected,
  onSelect,
  onEdit,
  onDelete,
  onSetDefault,
}: {
  address: Address;
  isSelected: boolean;
  onSelect: () => void;
  onEdit: () => void;
  onDelete: () => void;
  onSetDefault: () => void;
}) {
  return (
    <div
      onClick={onSelect}
      className={cn(
        'relative p-4 rounded-xl border-2 transition-all cursor-pointer',
        isSelected
          ? 'border-amber-500 bg-amber-50 dark:bg-amber-900/20'
          : 'border-slate-200 dark:border-slate-700 hover:border-amber-300 dark:hover:border-amber-600'
      )}
    >
      {isSelected && (
        <div className="absolute top-2 right-2 w-6 h-6 bg-amber-500 text-white rounded-full flex items-center justify-center">
          <CheckCircle2 className="w-4 h-4" />
        </div>
      )}
      <div className="flex items-start justify-between gap-4">
        <div className="flex-1 min-w-0">
          <div className="flex items-center gap-2 mb-2">
            <h4 className="font-semibold text-slate-900 dark:text-white">{address.name}</h4>
            {address.is_default && (
              <Badge variant="amber" className="text-xs">Default</Badge>
            )}
          </div>
          <p className="text-slate-600 dark:text-slate-400 text-sm">{address.phone}</p>
          <div className="text-sm text-slate-700 dark:text-slate-300 mt-2 space-y-0.5">
            <p>{address.address_line_1}{address.address_line_2 ? `, ${address.address_line_2}` : ''}</p>
            {address.landmark && <p className="text-xs text-slate-500">Landmark: {address.landmark}</p>}
            <p>{address.city}, {address.state} - {address.postal_code}</p>
          </div>
        </div>
        <div className="flex flex-col gap-2 flex-shrink-0">
          <button onClick={(e) => { e.stopPropagation(); onEdit(); }} className="text-sm text-amber-600 hover:underline">Edit</button>
          <button onClick={(e) => { e.stopPropagation(); onDelete(); }} className="text-sm text-rose-500 hover:underline">Delete</button>
          {!address.is_default && (
            <button onClick={(e) => { e.stopPropagation(); onSetDefault(); }} className="text-sm text-slate-500 hover:underline">Set as default</button>
          )}
        </div>
      </div>
    </div>
  );
}

function DeliverySection({
  selectedAddress,
  deliveryDate,
  onDeliveryDateChange,
  deliverySlot,
  onDeliverySlotChange,
  deliverySlots,
  minDate,
  maxDate,
  formatDate,
  serviceable,
  checkingServiceability,
  giftMessage,
  onGiftMessageChange,
  packagingType,
  onPackagingTypeChange,
}: {
  selectedAddress: Address | undefined;
  deliveryDate: string;
  onDeliveryDateChange: (date: string) => void;
  deliverySlot: string;
  onDeliverySlotChange: (slot: string) => void;
  deliverySlots: DeliverySlotUI[];
  minDate: string;
  maxDate: string;
  formatDate: (dateStr: string) => string;
  serviceable: { serviceable: boolean; message: string } | null;
  checkingServiceability: boolean;
  giftMessage: string;
  onGiftMessageChange: (message: string) => void;
  packagingType: string;
  onPackagingTypeChange: (type: string) => void;
}) {
  return (
    <div className="space-y-6">
      {/* Address Summary */}
      {selectedAddress && (
        <div className="p-4 rounded-xl bg-slate-50 dark:bg-slate-800/50 border border-slate-200 dark:border-slate-700">
          <div className="flex items-center gap-3">
            <MapPin className="w-5 h-5 text-amber-500" />
            <div className="flex-1">
              <p className="font-medium text-slate-900 dark:text-white">Delivering to:</p>
              <div className="text-sm text-slate-600 dark:text-slate-400 space-y-0.5">
                <p>{selectedAddress.name}, {selectedAddress.phone}</p>
                <p>{selectedAddress.address_line_1}{selectedAddress.address_line_2 ? `, ${selectedAddress.address_line_2}` : ''}</p>
                <p>{selectedAddress.city}, {selectedAddress.state} - {selectedAddress.postal_code}</p>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Serviceability Check */}
      {serviceable && (
        <div className={cn(
          'p-4 rounded-xl border flex items-center gap-3',
          serviceable.serviceable
            ? 'bg-emerald-50 dark:bg-emerald-900/20 border-emerald-200 dark:border-emerald-800'
            : 'bg-rose-50 dark:bg-rose-900/20 border-rose-200 dark:border-rose-800'
        )}>
          {serviceable.serviceable ? (
            <>
              <CheckCircle2 className="w-5 h-5 text-emerald-500 flex-shrink-0" />
              <p className="text-emerald-700 dark:text-emerald-300 font-medium">{serviceable.message}</p>
            </>
          ) : (
            <>
              <XCircle className="w-5 h-5 text-rose-500 flex-shrink-0" />
              <p className="text-rose-700 dark:text-rose-300 font-medium">{serviceable.message}</p>
            </>
          )}
        </div>
      )}

      {/* Delivery Date */}
      <div>
        <label className="label-text mb-2 block">Delivery Date</label>
        <Input
          type="date"
          value={deliveryDate}
          onChange={(e) => onDeliveryDateChange(e.target.value)}
          min={minDate}
          max={maxDate}
          className="w-full max-w-xs"
          required
        />
        {deliveryDate && (
          <p className="text-sm text-amber-600 dark:text-amber-400 mt-1">
            Selected: {formatDate(deliveryDate)}
          </p>
        )}
      </div>

      {/* Delivery Time Slot */}
      <div>
        <label className="label-text mb-2 block">Time Slot</label>
        <div className="grid grid-cols-3 gap-3">
          {deliverySlots.map(slot => (
            <button
              key={slot.id}
              onClick={() => onDeliverySlotChange(slot.id)}
              className={cn(
                'p-4 rounded-xl border-2 text-center transition-all',
                deliverySlot === slot.id
                  ? 'border-amber-500 bg-amber-50 dark:bg-amber-900/20'
                  : 'border-slate-200 dark:border-slate-700 hover:border-amber-300 dark:hover:border-amber-600'
              )}
            >
              <p className="font-medium text-sm text-slate-900 dark:text-white">{slot.label}</p>
            </button>
          ))}
        </div>
      </div>

      {/* Gift Message */}
      <div>
        <label className="label-text mb-2 block flex items-center gap-2">
          <Gift className="w-4 h-4 text-amber-500" />
          Gift Message (Optional)
        </label>
        <Textarea
          value={giftMessage}
          onChange={(e) => onGiftMessageChange(e.target.value)}
          placeholder="Add a personal message for the recipient..."
          rows={3}
          maxLength={200}
        />
        <p className="text-xs text-slate-500 dark:text-slate-400 text-right mt-1">
          {giftMessage.length}/200 characters
        </p>
      </div>

      {/* Packaging Options */}
      <div>
        <label className="label-text mb-2 block flex items-center gap-2">
          <Sparkles className="w-4 h-4 text-amber-500" />
          Gift Packaging
        </label>
        <div className="grid grid-cols-3 gap-3">
          {[
            { id: 'standard', name: 'Standard', desc: 'Free', icon: Gift, features: ['Elegant gift box', 'Satin ribbon'] },
            { id: 'premium', name: 'Premium', desc: '₹99', icon: Sparkles, features: ['Premium box', 'Custom ribbon', 'Tissue wrap'] },
            { id: 'luxury', name: 'Luxury', desc: '₹199', icon: Sparkles, features: ['Luxury keepsake box', 'Hand-tied bow', 'Fragrance sachet', 'Personalized tag'] },
          ].map(pkg => (
            <button
              key={pkg.id}
              onClick={() => onPackagingTypeChange(pkg.id)}
              className={cn(
                'p-4 rounded-xl border-2 text-left transition-all',
                packagingType === pkg.id
                  ? 'border-amber-500 bg-amber-50 dark:bg-amber-900/20'
                  : 'border-slate-200 dark:border-slate-700 hover:border-amber-300 dark:hover:border-amber-600'
              )}
            >
              <div className="flex items-center gap-2 mb-2">
                <pkg.icon className="w-5 h-5 text-amber-500" />
                <span className="font-semibold text-slate-900 dark:text-white">{pkg.name}</span>
              </div>
              <p className="text-sm font-bold text-amber-600 dark:text-amber-400 mb-2">{pkg.desc}</p>
              <ul className="text-xs text-slate-600 dark:text-slate-400 space-y-1">
                {pkg.features.map((f, i) => (
                  <li key={i} className="flex items-center gap-1">
                    <CheckCircle2 className="w-3 h-3 text-emerald-500" />
                    {f}
                  </li>
                ))}
              </ul>
            </button>
          ))}
        </div>
      </div>
    </div>
  );
}

function PaymentSection({
  subtotal,
  shipping,
  packagingFee,
  total,
  onBack,
  onPlaceOrder,
  isProcessing = false,
}: {
  subtotal: number;
  shipping: number;
  packagingFee: number;
  total: number;
  onBack: () => void;
  onPlaceOrder: (method: string) => void;
  isProcessing?: boolean;
}) {
  const [selectedMethod, setSelectedMethod] = useState<'upi' | 'card' | 'netbanking' | 'cod'>('upi');
  const paymentMethods = [
    { id: 'upi' as const, name: 'UPI', detail: 'Use your preferred UPI app', icon: Smartphone },
    { id: 'card' as const, name: 'Cards', detail: 'Credit or debit card', icon: CreditCard },
    { id: 'netbanking' as const, name: 'Net banking', detail: 'Pay from your bank account', icon: Building2 },
    { id: 'cod' as const, name: 'Cash on delivery', detail: 'Pay when your order arrives', icon: Banknote },
  ];

  return (
    <div className="space-y-5">
      <section aria-labelledby="payment-method-heading" className="space-y-3">
        <div>
          <p className="text-xs font-bold uppercase tracking-[0.16em] text-rose-800 dark:text-amber-300">Payment</p>
          <h2 id="payment-method-heading" className="mt-1 text-xl font-bold text-[#123A32] dark:text-white">Choose how to pay</h2>
          <p className="mt-1 text-sm text-slate-700 dark:text-slate-300">Select a payment option. Online payment opens the available methods at checkout.</p>
        </div>
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          {paymentMethods.map(({ id, name, detail, icon: Icon }) => {
            const isSelected = selectedMethod === id;
            return (
              <button
                key={id}
                type="button"
                aria-pressed={isSelected}
                onClick={() => setSelectedMethod(id)}
                className={cn(
                  'flex min-h-[84px] items-center gap-3 rounded-2xl border-2 p-4 text-left transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-700 focus-visible:ring-offset-2',
                  isSelected
                    ? 'border-[#123A32] bg-[#E7F1EC] text-[#123A32] dark:border-emerald-400 dark:bg-emerald-950/40 dark:text-white'
                    : 'border-slate-300 bg-white text-slate-900 hover:border-amber-600 hover:bg-amber-50/50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100'
                )}
              >
                <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-white text-[#123A32] shadow-sm dark:bg-slate-800 dark:text-emerald-300"><Icon className="h-5 w-5" aria-hidden="true" /></span>
                <span className="min-w-0 flex-1">
                  <span className="block text-sm font-bold">{name}</span>
                  <span className="mt-0.5 block text-xs text-slate-600 dark:text-slate-300">{detail}</span>
                </span>
                <span className={cn('h-4 w-4 shrink-0 rounded-full border-2', isSelected ? 'border-[#123A32] bg-[#123A32] ring-2 ring-white dark:border-emerald-300 dark:bg-emerald-300' : 'border-slate-400')} aria-hidden="true" />
              </button>
            );
          })}
        </div>
      </section>

      {selectedMethod === 'upi' && (
        <div className="rounded-2xl border border-amber-300 bg-[#FFF9EF] p-4 sm:p-5 dark:border-amber-800 dark:bg-slate-900">
          <p className="text-sm font-bold text-[#123A32] dark:text-amber-200">Pay with a UPI app</p>
          <p className="mt-1 text-xs text-slate-700 dark:text-slate-300">Choose an app in the payment window. These are common UPI options.</p>
          <div className="mt-4 grid grid-cols-2 gap-2 sm:grid-cols-4">
            {[
              { name: 'Google Pay', src: '/images/payments/google-pay.svg' },
              { name: 'PhonePe', src: '/images/payments/phonepe.svg' },
              { name: 'Paytm', src: '/images/payments/paytm.svg' },
            ].map((app) => (
              <div key={app.name} className="flex min-h-16 items-center justify-center gap-2 rounded-xl border border-amber-200 bg-white px-3 py-2 dark:border-slate-700 dark:bg-slate-800">
                <img src={app.src} alt="" aria-hidden="true" className="h-7 w-8 shrink-0 object-contain" />
                <span className="text-xs font-semibold text-slate-900 dark:text-slate-100">{app.name}</span>
              </div>
            ))}
            <div className="flex min-h-16 items-center justify-center rounded-xl border border-dashed border-amber-300 bg-white/70 px-3 py-2 text-xs font-semibold text-slate-700 dark:border-slate-600 dark:bg-slate-800 dark:text-slate-200">
              Other UPI apps
            </div>
          </div>
        </div>
      )}

      <section aria-labelledby="payment-summary-heading" className="rounded-2xl border border-slate-200 bg-white p-4 dark:border-slate-700 dark:bg-slate-900">
        <h3 id="payment-summary-heading" className="font-semibold text-slate-900 dark:text-white">Order total</h3>
        <dl className="mt-3 space-y-2 text-sm">
          <div className="flex justify-between"><dt className="text-slate-600 dark:text-slate-300">Subtotal</dt><dd>{formatCurrency(subtotal)}</dd></div>
          <div className="flex justify-between"><dt className="text-slate-600 dark:text-slate-300">Delivery</dt><dd>{shipping === 0 ? 'Free' : formatCurrency(shipping)}</dd></div>
          {packagingFee > 0 && <div className="flex justify-between"><dt className="text-slate-600 dark:text-slate-300">Gift packaging</dt><dd>{formatCurrency(packagingFee)}</dd></div>}
          <div className="flex justify-between border-t border-slate-200 pt-3 text-base font-bold dark:border-slate-700"><dt>Total</dt><dd className="text-[#123A32] dark:text-emerald-300">{formatCurrency(total)}</dd></div>
        </dl>
      </section>

      <div className="flex flex-col gap-3 sm:flex-row">
        <Button variant="secondary" onClick={onBack} leftIcon={<ArrowLeft className="h-4 w-4" />} className="min-h-[48px] flex-1" disabled={isProcessing}>Back</Button>
        <Button onClick={() => onPlaceOrder(selectedMethod)} className="min-h-[48px] flex-1 bg-[#123A32] font-bold text-white hover:bg-emerald-900" size="lg" disabled={isProcessing} isLoading={isProcessing}>
          {isProcessing ? 'Processing order…' : selectedMethod === 'cod' ? `Confirm order · ${formatCurrency(total)}` : `Continue to pay · ${formatCurrency(total)}`}
        </Button>
      </div>
      <p className="text-center text-xs text-slate-700 dark:text-slate-300">You’ll review the selected payment method before completing payment.</p>
    </div>
  );
}

function OrderSummary({
  items,
  subtotal,
  shipping,
  packagingFee,
  total,
  selectedAddress,
  deliveryDate,
  deliverySlot,
  formatDate,
  giftMessage,
  packagingType,
}: {
  items: CartItem[];
  subtotal: number;
  shipping: number;
  packagingFee: number;
  total: number;
  selectedAddress: Address | undefined;
  deliveryDate: string;
  deliverySlot: string;
  formatDate: (dateStr: string) => string;
  giftMessage: string;
  packagingType: string;
}) {
  const packagingNames = { standard: 'Standard (Free)', premium: 'Premium (₹99)', luxury: 'Luxury (₹199)' };
  const slotNames: Record<string, string> = {
    morning: 'Morning (9 AM - 12 PM)',
    afternoon: 'Afternoon (12 PM - 4 PM)',
    evening: 'Evening (4 PM - 8 PM)',
  };

  return (
    <div className="sticky top-24 space-y-6">
      <Card variant="elevated" padding="lg">
        <h3 className="font-bold text-lg text-slate-900 dark:text-white mb-6">Order Summary</h3>

        <div className="space-y-3 max-h-60 overflow-y-auto pr-2">
          {items.map(item => {
            const isCustomHamper = !!item.custom_hamper_id;
            const name = isCustomHamper ? item.custom_hamper?.name : item.product?.name;
            const price = isCustomHamper ? (item.custom_hamper?.total_price ?? item.price_at_add ?? 0) : (item.product?.price ?? item.price_at_add ?? 0);
            return (
              <div key={item.id} className="flex items-center gap-3 p-3 rounded-lg bg-slate-50 dark:bg-slate-800/50">
                <div className="w-12 h-12 rounded-lg bg-slate-100 dark:bg-slate-800 flex items-center justify-center flex-shrink-0 overflow-hidden">
                  {item.product?.images?.[0] ? (
                    <img src={item.product.images[0]} alt={name || ''} className="w-full h-full object-cover" />
                  ) : (
                    <Gift className="w-5 h-5 text-slate-400" />
                  )}
                </div>
                <div className="flex-1 min-w-0">
                  <p className="font-medium text-sm text-slate-900 dark:text-white truncate">{name || 'Custom Hamper'}</p>
                  <p className="text-xs text-slate-500 dark:text-slate-400">Qty: {item.quantity}</p>
                </div>
                <p className="font-bold text-amber-600 dark:text-amber-400 text-sm">
                  {formatCurrency((price || 0) * item.quantity)}
                </p>
              </div>
            );
          })}
        </div>

        <div className="border-t border-slate-200 dark:border-slate-700 my-4 pt-4 space-y-2 text-sm">
          <div className="flex justify-between"><span className="text-slate-600 dark:text-slate-400">Subtotal</span><span>{formatCurrency(subtotal)}</span></div>
          <div className="flex justify-between"><span className="text-slate-600 dark:text-slate-400">Shipping</span><span>{shipping === 0 ? 'Free' : formatCurrency(shipping)}</span></div>
          {packagingFee > 0 && (
            <div className="flex justify-between"><span className="text-slate-600 dark:text-slate-400">Packaging</span><span>{formatCurrency(packagingFee)}</span></div>
          )}
          <div className="border-t border-slate-200 dark:border-slate-700 pt-2 flex justify-between font-bold text-lg">
            <span>Total</span>
            <span>{formatCurrency(total)}</span>
          </div>
        </div>

        <div className="pt-4 border-t border-slate-200 dark:border-slate-700 space-y-3 text-sm">
          {selectedAddress && (
            <div className="p-3 rounded-lg bg-slate-50 dark:bg-slate-800/50">
              <p className="font-medium text-slate-700 dark:text-slate-300 mb-1 flex items-center gap-2">
                <MapPin className="w-4 h-4 text-amber-500" />
                Delivery Address
              </p>
              <div className="text-slate-600 dark:text-slate-400 text-xs space-y-0.5">
                <p className="font-semibold text-slate-800 dark:text-slate-200">{selectedAddress.name}</p>
                <p>{selectedAddress.address_line_1}{selectedAddress.address_line_2 ? `, ${selectedAddress.address_line_2}` : ''}</p>
                <p>{selectedAddress.city}, {selectedAddress.state} - {selectedAddress.postal_code}</p>
                {selectedAddress.phone && <p className="text-slate-500 pt-0.5">📞 {selectedAddress.phone}</p>}
              </div>
            </div>
          )}

          {deliveryDate && (
            <div className="p-3 rounded-lg bg-slate-50 dark:bg-slate-800/50">
              <p className="font-medium text-slate-700 dark:text-slate-300 mb-1 flex items-center gap-2">
                <Calendar className="w-4 h-4 text-amber-500" />
                Delivery Date
              </p>
              <p className="text-slate-600 dark:text-slate-400">{formatDate(deliveryDate)}</p>
            </div>
          )}

          {deliverySlot && (
            <div className="p-3 rounded-lg bg-slate-50 dark:bg-slate-800/50">
              <p className="font-medium text-slate-700 dark:text-slate-300 mb-1 flex items-center gap-2">
                <Clock className="w-4 h-4 text-amber-500" />
                Time Slot
              </p>
              <p className="text-slate-600 dark:text-slate-400">{slotNames[deliverySlot]}</p>
            </div>
          )}

          {giftMessage && (
            <div className="p-3 rounded-lg bg-gradient-to-br from-amber-50 to-rose-50 dark:from-amber-900/20 dark:to-rose-900/20 border border-amber-200 dark:border-amber-800">
              <p className="font-medium text-slate-700 dark:text-slate-300 mb-1 flex items-center gap-2">
                <Gift className="w-4 h-4 text-amber-500" />
                Gift Message
              </p>
              <p className="font-serif-luxury italic text-slate-800 dark:text-slate-200">"{giftMessage}"</p>
            </div>
          )}

          <div className="p-3 rounded-lg bg-slate-50 dark:bg-slate-800/50">
            <p className="font-medium text-slate-700 dark:text-slate-300 mb-1 flex items-center gap-2">
              <Sparkles className="w-4 h-4 text-amber-500" />
              Packaging
            </p>
            <p className="text-slate-600 dark:text-slate-400">{packagingNames[packagingType as keyof typeof packagingNames]}</p>
          </div>
        </div>
      </Card>
    </div>
  );
}
