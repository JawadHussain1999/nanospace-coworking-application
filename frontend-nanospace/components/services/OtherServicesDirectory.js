import { useEffect, useMemo, useState } from 'react';
import { useRouter } from 'next/router';
import Image from 'next/image';
import {
  Alert,
  Badge,
  Button,
  Card,
  CardBody,
  Form,
  FormGroup,
  Input,
  Label,
  Modal,
  ModalBody,
  ModalFooter,
  ModalHeader,
  Spinner,
} from 'reactstrap';
import {
  FiBriefcase,
  FiCreditCard,
  FiEdit2,
  FiExternalLink,
  FiArrowLeft,
  FiMail,
  FiLock,
  FiMapPin,
  FiPhone,
  FiPlus,
  FiSearch,
  FiTrash2,
} from 'react-icons/fi';
import { api, getApiCollection, getApiErrorMessage, getApiPayload, isApiEnabled } from '../../services/api';
import { readDemoJson, writeDemoJson } from '../../services/demoStorage';
import { showSuccess } from '../../utils/toast';
import useDataChangeVersion from '../../hooks/useDataChangeVersion';

const EMPTY_FORM = {
  name: '',
  category: '',
  description: '',
  phone: '',
  email: '',
  website: '',
  serviceArea: '',
  branchId: '',
};

let razorpayScriptPromise;
function loadRazorpayCheckout() {
  if (typeof window !== 'undefined' && window.Razorpay) return Promise.resolve();
  if (razorpayScriptPromise) return razorpayScriptPromise;
  razorpayScriptPromise = new Promise((resolve, reject) => {
    const script = document.createElement('script');
    script.src = 'https://checkout.razorpay.com/v1/checkout.js';
    script.async = true;
    script.onload = () => {
      if (window.Razorpay) resolve();
      else reject(new Error('Razorpay checkout did not load correctly.'));
    };
    script.onerror = () => {
      razorpayScriptPromise = null;
      reject(new Error('Razorpay checkout could not be loaded. Check your connection and try again.'));
    };
    document.body.appendChild(script);
  });
  return razorpayScriptPromise;
}

const isAdministrator = (role) => ['super_admin', 'branch_admin'].includes(role);
const SERVICE_CATEGORIES = [
  {
    name: 'Legal & Compliance',
    description: 'Lawyers, contract reviews, company registration and compliance guidance.',
    examples: 'Lawyers · Company registration · Contract review',
    artwork: 'legal',
  },
  {
    name: 'Interior Design',
    description: 'Office space planning, interior design, fit-outs and renovation.',
    examples: 'Office interiors · Space planning · Fit-outs',
    artwork: 'interior',
  },
  {
    name: 'IT & Networking',
    description: 'IT support, network setup, device servicing and security solutions.',
    examples: 'IT support · Wi-Fi setup · Device repair',
    artwork: 'technology',
  },
  {
    name: 'Catering & Pantry',
    description: 'Office meals, event catering, pantry supplies and refreshments.',
    examples: 'Office meals · Event catering · Pantry supplies',
    artwork: 'catering',
  },
  {
    name: 'Furniture & Office Supplies',
    description: 'Office furniture, ergonomic seating, equipment and everyday supplies.',
    examples: 'Desks & chairs · Office equipment · Supplies',
    artwork: 'furniture',
  },
  {
    name: 'Accounting & Tax',
    description: 'Bookkeeping, accounting, GST filing and tax advisory services.',
    examples: 'Bookkeeping · GST filing · Tax advisory',
    artwork: 'accounting',
  },
  {
    name: 'Branding & Printing',
    description: 'Graphic design, business stationery, signage and print services.',
    examples: 'Graphic design · Signage · Printing',
    artwork: 'branding',
  },
  {
    name: 'Photography',
    description: 'Professional photography for events, office spaces, products and teams.',
    examples: 'Corporate events · Headshots · Product photography',
    artwork: 'photography',
  },
  {
    name: 'Cleaning & Facility Management',
    description: 'Office cleaning, maintenance, pest control and facility support.',
    examples: 'Office cleaning · Maintenance · Pest control',
    artwork: 'facility',
  },
  {
    name: 'Moving & Relocation',
    description: 'Office shifting, packing, local transport and relocation support.',
    examples: 'Office shifting · Packing · Transport',
    artwork: 'moving',
  },
  {
    name: 'Business Services',
    description: 'Recruitment, consulting, event support and other business services.',
    examples: 'Recruitment · Consulting · Event support',
    artwork: 'business',
  },
];

const SERVICE_PHOTOS = Object.fromEntries(
  ['legal', 'interior', 'technology', 'catering', 'furniture', 'accounting', 'branding', 'photography', 'facility', 'moving', 'business']
    .map((category) => [category, `/images/service-categories/${category}.jpg`]),
);

function ServiceCategoryArtwork({ category, label }) {
  const src = category.imageData || SERVICE_PHOTOS[category.artwork] || SERVICE_PHOTOS.business;

  return (
    <Image
      className="other-service-category-artwork"
      src={src}
      alt={`${label} service`}
      width={1200}
      height={675}
      sizes="(max-width: 576px) 100vw, (max-width: 1200px) 50vw, 360px"
      unoptimized={src.startsWith('data:')}
    />
  );
}
const DEMO_SERVICES_KEY = 'nanospace-demo-other-services';
const DEMO_SERVICE_CATEGORIES_KEY = 'nanospace-demo-service-categories';
const DEFAULT_DEMO_SERVICES = [
  {
    id: 'DEMO-SVC-101',
    name: 'Deccan Legal Associates',
    category: 'Legal & Compliance',
    description: 'Business contracts, company registration and compliance guidance.',
    phone: '+91 90000 10101',
    email: 'hello@deccanlegal.example',
    website: 'https://deccanlegal.example',
    service_area: 'Hyderabad',
    branch_name: 'All Branches',
    contactUnlockPrice: 1,
    hasPhone: true,
    hasEmail: true,
    hasWebsite: true,
    hasContactDetails: true,
    contactUnlocked: false,
    is_active: true,
  },
  {
    id: 'DEMO-SVC-102',
    name: 'BlueLake IT Support',
    category: 'IT & Networking',
    description: 'Office network setup, device servicing and managed IT support.',
    phone: '+91 90000 20202',
    email: 'support@bluelakeit.example',
    website: 'https://bluelakeit.example',
    service_area: 'Hyderabad',
    branch_name: 'Nanakramguda',
    contactUnlockPrice: 1,
    hasPhone: true,
    hasEmail: true,
    hasWebsite: true,
    hasContactDetails: true,
    contactUnlocked: false,
    is_active: true,
  },
  {
    id: 'DEMO-SVC-103',
    name: 'FreshLeaf Office Catering',
    category: 'Catering & Pantry',
    description: 'Daily office meals, meeting catering and pantry supplies.',
    phone: '+91 90000 30303',
    email: 'orders@freshleaf.example',
    website: '',
    service_area: 'Hyderabad',
    branch_name: 'All Branches',
    contactUnlockPrice: 1,
    hasPhone: true,
    hasEmail: true,
    hasWebsite: false,
    hasContactDetails: true,
    contactUnlocked: false,
    is_active: true,
  },
];

function providerCanBeManaged(provider, user) {
  if (user.role === 'super_admin') return true;
  return Boolean(user.role === 'branch_admin' && provider.branch_id && provider.branch_id === (user.branch_id || user.branchId));
}

function normalizeWebsite(value) {
  const website = String(value || '').trim();
  if (!website) return '';
  return /^https?:\/\//i.test(website) ? website : `https://${website}`;
}

function categorySlug(value) {
  return String(value || '')
    .toLowerCase()
    .replace(/&/g, ' and ')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '');
}

export default function OtherServicesDirectory({ user, categorySlug: routeCategorySlug = '' }) {
  const router = useRouter();
  const dataChangeVersion = useDataChangeVersion();
  const canManageServices = isAdministrator(user?.role);
  const [services, setServices] = useState([]);
  const [branches, setBranches] = useState([]);
  const [query, setQuery] = useState('');
  const [includeInactive, setIncludeInactive] = useState(false);
  const [loading, setLoading] = useState(isApiEnabled);
  const [error, setError] = useState('');
  const [branchError, setBranchError] = useState('');
  const [unlockingServiceId, setUnlockingServiceId] = useState('');
  const [saving, setSaving] = useState(false);
  const [demoServicesLoaded, setDemoServicesLoaded] = useState(false);
  const [serviceCategories, setServiceCategories] = useState([]);
  const [demoCategoriesLoaded, setDemoCategoriesLoaded] = useState(false);
  const [categoryModalOpen, setCategoryModalOpen] = useState(false);
  const [categorySaving, setCategorySaving] = useState(false);
  const [categoryForm, setCategoryForm] = useState({ name: '', description: '' });
  const [categoryImage, setCategoryImage] = useState(null);
  const [modalOpen, setModalOpen] = useState(false);
  const [editingService, setEditingService] = useState(null);
  const [serviceToRemove, setServiceToRemove] = useState(null);
  const [form, setForm] = useState(EMPTY_FORM);

  useEffect(() => {
    if (isApiEnabled) return undefined;
    let active = true;
    Promise.resolve().then(() => {
      try {
        const saved = readDemoJson(DEMO_SERVICES_KEY);
        if (active) setServices(Array.isArray(saved) ? saved : DEFAULT_DEMO_SERVICES);
      } catch (loadError) {
        console.error('Could not load demo service providers:', loadError);
        if (active) {
          setServices(DEFAULT_DEMO_SERVICES);
          setError('Demo providers could not be loaded from this browser. Showing sample providers.');
        }
      } finally {
        if (active) {
          setLoading(false);
          setDemoServicesLoaded(true);
        }
      }
    });
    return () => { active = false; };
  }, []);

  useEffect(() => {
    if (isApiEnabled || !demoServicesLoaded) return;
    const timeout = window.setTimeout(() => {
      try {
        writeDemoJson(DEMO_SERVICES_KEY, services);
      } catch (saveError) {
        console.error('Could not save demo service providers:', saveError);
        setError('Demo providers could not be saved in this browser.');
      }
    }, 0);
    return () => window.clearTimeout(timeout);
  }, [demoServicesLoaded, services]);

  useEffect(() => {
    if (!isApiEnabled) return undefined;
    let active = true;
    const fetchServices = async () => {
      try {
        const response = await api.otherServices.list(
          canManageServices && includeInactive ? { includeInactive: true } : undefined
        );
        if (!active) return;
        setServices(getApiCollection(response));
        setError('');
      } catch (loadError) {
        if (!active) return;
        console.error('Could not load the other services directory:', loadError);
        setError(getApiErrorMessage(loadError, 'The service directory could not be loaded.'));
      } finally {
        if (active) setLoading(false);
      }
    };
    fetchServices();
    return () => { active = false; };
  }, [canManageServices, dataChangeVersion, includeInactive]);

  useEffect(() => {
    if (!isApiEnabled) {
      let active = true;
      Promise.resolve().then(() => {
        try {
          const savedCategories = readDemoJson(DEMO_SERVICE_CATEGORIES_KEY);
          if (active) setServiceCategories(Array.isArray(savedCategories) ? savedCategories : []);
        } catch (loadError) {
          console.error('Could not load custom service categories:', loadError);
          if (active) setError('Custom service categories could not be loaded from this browser.');
        } finally {
          if (active) setDemoCategoriesLoaded(true);
        }
      });
      return () => { active = false; };
    }

    let active = true;
    api.otherServices.categories()
      .then((response) => {
        if (active) setServiceCategories(getApiCollection(response));
      })
      .catch((loadError) => {
        console.error('Could not load custom service categories:', loadError);
        if (active) setError(getApiErrorMessage(loadError, 'Service categories could not be loaded.'));
      });
    return () => { active = false; };
  }, [dataChangeVersion]);

  useEffect(() => {
    if (isApiEnabled || !demoCategoriesLoaded) return undefined;
    const timeout = window.setTimeout(() => {
      try {
        writeDemoJson(DEMO_SERVICE_CATEGORIES_KEY, serviceCategories);
      } catch (saveError) {
        console.error('Could not save custom service categories:', saveError);
        setError('Service categories could not be saved in this browser.');
      }
    }, 0);
    return () => window.clearTimeout(timeout);
  }, [demoCategoriesLoaded, serviceCategories]);

  useEffect(() => {
    if (!isApiEnabled || user?.role !== 'super_admin') return;
    let active = true;
    api.branches.list()
      .then((response) => {
        if (active) setBranches(getApiCollection(response).filter((branch) => branch.is_active !== false));
      })
      .catch((loadError) => {
        if (!active) return;
        console.error('Could not load branches for service listings:', loadError);
        setBranchError(getApiErrorMessage(loadError, 'The branch list could not be loaded.'));
      });
    return () => { active = false; };
  }, [user?.role]);

  const serviceCategoryCards = useMemo(() => {
    const knownCategories = new Set(SERVICE_CATEGORIES.map((category) => category.name.toLowerCase()));
    const customCategories = [...new Set(services
      .map((service) => String(service.category || '').trim())
      .filter((category) => category && !knownCategories.has(category.toLowerCase())))]
      .map((name) => ({
        name,
        description: `Browse ${name.toLowerCase()} providers and services available to the NanoSpace community.`,
        examples: 'Local providers · Business support · Professional services',
        artwork: 'business',
      }));
    const categoriesByName = new Map(
      [...customCategories, ...serviceCategories].map((category) => [category.name.toLowerCase(), category]),
    );
    return [...SERVICE_CATEGORIES, ...categoriesByName.values()].map((category) => ({
      ...category,
      description: category.description || `Browse ${category.name.toLowerCase()} providers and services available to the NanoSpace community.`,
      examples: category.examples || 'Local providers · Business support · Professional services',
      providerCount: services.filter((service) =>
        String(service.category || '').toLowerCase() === category.name.toLowerCase()
      ).length,
    }));
  }, [serviceCategories, services]);
  const activeCategory = useMemo(
    () => serviceCategoryCards.find((category) => categorySlug(category.name) === routeCategorySlug) || null,
    [routeCategorySlug, serviceCategoryCards],
  );

  const openAddCategory = () => {
    setCategoryForm({ name: '', description: '' });
    setCategoryImage(null);
    setCategoryModalOpen(true);
  };

  const saveCategory = async (event) => {
    event.preventDefault();
    const name = categoryForm.name.trim();
    const description = categoryForm.description.trim();
    if (!name || !categoryImage) {
      setError(!name ? 'Enter a service category name.' : 'Choose an image for this category.');
      return;
    }
    if (!['image/jpeg', 'image/png', 'image/webp'].includes(categoryImage.type) || categoryImage.size > 5 * 1024 * 1024) {
      setError('Choose a JPG, PNG, or WebP image up to 5 MB.');
      return;
    }
    if (serviceCategoryCards.some((category) => category.name.toLowerCase() === name.toLowerCase())) {
      setError('A service category with this name already exists.');
      return;
    }
    setCategorySaving(true);
    setError('');
    try {
      let savedCategory;
      if (isApiEnabled) {
        const payload = new FormData();
        payload.append('name', name);
        payload.append('description', description);
        payload.append('image', categoryImage);
        savedCategory = getApiPayload(await api.otherServices.createCategory(payload));
      } else {
        const imageData = await new Promise((resolve, reject) => {
          const reader = new FileReader();
          reader.onload = () => resolve(reader.result);
          reader.onerror = () => reject(new Error('The selected category image could not be read.'));
          reader.readAsDataURL(categoryImage);
        });
        savedCategory = {
          id: `DEMO-CAT-${Date.now()}`,
          name,
          description,
          imageData,
          artwork: 'business',
        };
      }
      setServiceCategories((current) => [...current, savedCategory]);
      setCategoryModalOpen(false);
      setCategoryForm({ name: '', description: '' });
      setCategoryImage(null);
      showSuccess(`Service category "${name}" added.`);
    } catch (saveError) {
      console.error('Could not save service category:', saveError);
      setError(getApiErrorMessage(saveError, 'The service category could not be saved.'));
    } finally {
      setCategorySaving(false);
    }
  };

  const visibleServices = useMemo(() => {
    const normalizedQuery = query.trim().toLowerCase();
    return services.filter((service) => {
      if (!includeInactive && service.is_active === false) return false;
      const activeCategoryName = activeCategory?.name || 'All services';
      if (activeCategoryName !== 'All services' &&
          String(service.category || '').toLowerCase() !== activeCategoryName.toLowerCase()) return false;
      if (!normalizedQuery) return true;
      return [
        service.name,
        service.category,
        service.description,
        service.service_area,
        service.branch_name,
        service.phone,
        service.email,
        service.website,
      ].some((value) => String(value || '').toLowerCase().includes(normalizedQuery));
    });
  }, [activeCategory, includeInactive, query, services]);

  const startCreate = (category = '') => {
    setEditingService(null);
    setForm({
      ...EMPTY_FORM,
      category,
      branchId: user?.role === 'branch_admin' ? user.branch_id || user.branchId || '' : '',
    });
    setModalOpen(true);
  };

  const startEdit = (service) => {
    setEditingService(service);
    setForm({
      name: service.name || '',
      category: service.category || '',
      description: service.description || '',
      phone: service.phone || '',
      email: service.email || '',
      website: service.website || '',
      serviceArea: service.service_area || '',
      branchId: service.branch_id || '',
    });
    setModalOpen(true);
  };

  const updateForm = (event) => {
    const { name, value } = event.target;
    setForm((current) => ({ ...current, [name]: value }));
  };

  const startContactUnlock = async (service) => {
    setError('');
    setUnlockingServiceId(service.id);
    if (!isApiEnabled) {
      setServices((current) => current.map((item) => item.id === service.id
        ? { ...item, contactUnlocked: true }
        : item));
      setUnlockingServiceId('');
      return;
    }
    try {
      const order = getApiPayload(await api.otherServices.createContactUnlockOrder(service.id));
      if (order.alreadyUnlocked && order.provider) {
        setServices((current) => current.map((item) => item.id === service.id
          ? { ...item, ...order.provider }
          : item));
        setUnlockingServiceId('');
        return;
      }

      await loadRazorpayCheckout();
      let verificationStarted = false;
      const checkout = new window.Razorpay({
        key: order.keyId,
        amount: order.amount,
        currency: order.currency,
        name: 'NanoSpace',
        description: `Unlock contact details for ${order.providerName}`,
        order_id: order.orderId,
        prefill: {
          name: user?.full_name || user?.name || '',
          email: user?.email || '',
          contact: user?.phone || '',
        },
        theme: { color: '#456be8' },
        modal: {
          ondismiss: () => {
            if (!verificationStarted) setUnlockingServiceId('');
          },
        },
        handler: async (payment) => {
          verificationStarted = true;
          try {
            const result = getApiPayload(await api.otherServices.verifyContactUnlock(service.id, {
              unlockId: order.unlockId,
              orderId: payment.razorpay_order_id,
              paymentId: payment.razorpay_payment_id,
              signature: payment.razorpay_signature,
            }));
            if (!result?.provider) throw new Error('Payment was verified, but provider contact details were not returned.');
            setServices((current) => current.map((item) => item.id === service.id
              ? { ...item, ...result.provider }
              : item));
          } catch (verificationError) {
            console.error('Could not verify provider contact unlock payment:', verificationError);
            setError(getApiErrorMessage(verificationError, 'Payment could not be verified. Contact details remain locked.'));
          } finally {
            setUnlockingServiceId('');
          }
        },
      });
      checkout.on('payment.failed', (failure) => {
        console.error('Provider contact unlock payment failed:', failure?.error);
        setError(failure?.error?.description || 'Payment failed. Your contact details remain locked.');
        setUnlockingServiceId('');
      });
      checkout.open();
    } catch (unlockError) {
      console.error(`Could not start contact unlock for provider ${service.id}:`, unlockError);
      setError(getApiErrorMessage(unlockError, 'Could not start secure checkout. Please try again.'));
      setUnlockingServiceId('');
    }
  };

  const saveService = async (event) => {
    event.preventDefault();
    setSaving(true);
    setError('');
    const payload = {
      name: form.name.trim(),
      category: form.category.trim(),
      description: form.description.trim(),
      phone: form.phone.trim(),
      email: form.email.trim(),
      website: normalizeWebsite(form.website),
      serviceArea: form.serviceArea.trim(),
      ...(user?.role === 'super_admin' ? { branchId: form.branchId || null } : {}),
    };
    try {
      if (!isApiEnabled) {
        const savedProvider = {
          ...(editingService || {}),
          id: editingService?.id || `DEMO-SVC-${Date.now()}`,
          ...payload,
          service_area: payload.serviceArea,
          branch_id: payload.branchId || null,
          branch_name: user?.role === 'branch_admin' ? user.branch : 'All Branches',
          contactUnlocked: true,
          hasPhone: Boolean(payload.phone),
          hasEmail: Boolean(payload.email),
          hasWebsite: Boolean(payload.website),
          hasContactDetails: Boolean(payload.phone || payload.email || payload.website),
          contactUnlockPrice: 1,
          is_active: true,
        };
        setServices((current) => (
          editingService
            ? current.map((service) => service.id === editingService.id ? savedProvider : service)
            : [...current, savedProvider]
        ));
        setModalOpen(false);
        setEditingService(null);
        setForm(EMPTY_FORM);
        showSuccess(editingService ? 'Demo provider updated.' : 'Demo provider added.');
        return;
      }
      const response = editingService
        ? await api.otherServices.update(editingService.id, payload)
        : await api.otherServices.create(payload);
      const savedService = getApiPayload(response);
      const savedProvider = {
        ...savedService,
        contactUnlocked: true,
        hasPhone: Boolean(savedService.phone),
        hasEmail: Boolean(savedService.email),
        hasWebsite: Boolean(savedService.website),
        hasContactDetails: Boolean(savedService.phone || savedService.email || savedService.website),
        contactUnlockPrice: 1,
      };
      setServices((current) => (
        editingService
          ? current.map((service) => service.id === editingService.id ? { ...service, ...savedProvider } : service)
          : [...current, savedProvider].sort((a, b) => (
            String(a.category).localeCompare(String(b.category)) || String(a.name).localeCompare(String(b.name))
          ))
      ));
      setModalOpen(false);
      setEditingService(null);
      setForm(EMPTY_FORM);
    } catch (saveError) {
      console.error('Could not save service provider:', saveError);
      setError(getApiErrorMessage(saveError, 'The service provider could not be saved.'));
    } finally {
      setSaving(false);
    }
  };

  const removeService = async () => {
    if (!serviceToRemove) return;
    setSaving(true);
    setError('');
    try {
      if (!isApiEnabled) {
        setServices((current) => includeInactive
          ? current.map((service) => service.id === serviceToRemove.id ? { ...service, is_active: false } : service)
          : current.filter((service) => service.id !== serviceToRemove.id));
        setServiceToRemove(null);
        showSuccess('Demo provider removed.');
        return;
      }
      await api.otherServices.remove(serviceToRemove.id);
      setServices((current) => includeInactive
        ? current.map((service) => service.id === serviceToRemove.id ? { ...service, is_active: false } : service)
        : current.filter((service) => service.id !== serviceToRemove.id));
      setServiceToRemove(null);
    } catch (removeError) {
      console.error(`Could not remove service provider ${serviceToRemove.id}:`, removeError);
      setError(getApiErrorMessage(removeError, 'The service provider could not be removed.'));
    } finally {
      setSaving(false);
    }
  };

  return (
    <section className="other-services-page mt-4">
      <div className="other-services-heading">
        <div>
          <div className="eyebrow">NANOSPACE / SERVICE DIRECTORY{activeCategory ? ` / ${activeCategory.name.toUpperCase()}` : ''}</div>
          <h2>{activeCategory?.name || (routeCategorySlug ? 'Service category' : 'Other Services')}</h2>
          <p>{activeCategory?.description || (routeCategorySlug
            ? 'Browse providers listed in this service category.'
            : 'Find providers for catering, legal help, interiors, furniture and more.')}</p>
        </div>
        {activeCategory ? (
          <div className="other-services-admin-actions">
            {canManageServices && (
              <Button
                color="light"
                onClick={() => setIncludeInactive((current) => !current)}
                aria-pressed={includeInactive}
              >
                {includeInactive ? 'Hide inactive' : 'Show inactive'}
              </Button>
            )}
            <Button type="button" color="light" onClick={() => router.push('/other-services')}>
              <FiArrowLeft className="me-2" />All service categories
            </Button>
          </div>
        ) : canManageServices ? (
          <div className="other-services-admin-actions">
            <Button color="primary" className="btn-primary-custom" onClick={openAddCategory}>
              <FiPlus className="me-2" />Add service category
            </Button>
          </div>
        ) : null}
      </div>

      {routeCategorySlug && <div className="other-services-search-panel">
        <label className="other-services-search" htmlFor="other-services-search">
          <FiSearch aria-hidden="true" />
          <Input
            id="other-services-search"
            type="search"
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            placeholder="Search catering, lawyers, furniture..."
            aria-label="Search services"
          />
        </label>
      </div>}

      {!routeCategorySlug && <section className="other-service-categories" aria-labelledby="other-service-categories-heading">
        <div className="other-service-categories-heading">
          <div>
            <h3 id="other-service-categories-heading">Browse service categories</h3>
            <p>Explore the types of local professionals and business services you can find.</p>
          </div>
        </div>
        <div className="other-service-category-grid">
          {serviceCategoryCards.map((category) => {
            return (
              <Card className="other-service-category-card" key={category.name}>
                <CardBody>
                  <button
                    type="button"
                    className="other-service-category-select"
                    aria-label={`View ${category.name} providers`}
                    onClick={() => {
                      router.push(`/other-services/${categorySlug(category.name)}`);
                    }}
                  >
                    <span className="other-service-category-art">
                      <ServiceCategoryArtwork category={category} label={category.name} />
                    </span>
                    <span className="other-service-category-name">{category.name}</span>
                    <span className="other-service-category-description">{category.description}</span>
                    <span className="other-service-category-examples">{category.examples}</span>
                  </button>
                </CardBody>
              </Card>
            );
          })}
        </div>
      </section>}

      {error && <Alert color="danger">{error}</Alert>}
      {branchError && <Alert color="warning">{branchError}</Alert>}
      {routeCategorySlug && (loading ? (
        <div className="other-services-loading"><Spinner color="primary" />Loading service providers…</div>
      ) : routeCategorySlug && !activeCategory ? (
        <div className="other-services-empty">
          <span className="other-services-empty-icon"><FiSearch aria-hidden="true" /></span>
          <h3>Service category not found</h3>
          <p>This category may have been renamed or is no longer available.</p>
          <Button color="primary" className="btn-primary-custom" onClick={() => router.push('/other-services')}>
            <FiArrowLeft className="me-2" />Back to service categories
          </Button>
        </div>
      ) : visibleServices.length ? (
        <div className="other-services-grid">
          {visibleServices.map((service) => {
            const canManage = providerCanBeManaged(service, user || {});
            const website = normalizeWebsite(service.website);
            return (
              <Card className={`other-service-card ${service.is_active === false ? 'is-inactive' : ''}`} key={service.id}>
                <CardBody>
                  <div className="other-service-card-top">
                    <span className="other-service-icon"><FiBriefcase aria-hidden="true" /></span>
                    <div className="other-service-card-heading">
                      <Badge color="info" pill>{service.category}</Badge>
                      {service.is_active === false && <Badge color="secondary" pill>Inactive</Badge>}
                    </div>
                    {canManage && (
                      <div className="other-service-card-actions">
                        <Button color="light" size="sm" onClick={() => startEdit(service)} aria-label={`Edit ${service.name}`}>
                          <FiEdit2 />
                        </Button>
                        {service.is_active !== false && (
                          <Button color="light" size="sm" onClick={() => setServiceToRemove(service)} aria-label={`Remove ${service.name}`}>
                            <FiTrash2 />
                          </Button>
                        )}
                      </div>
                    )}
                  </div>
                  <h3>{service.name}</h3>
                  {service.description && <p className="other-service-description">{service.description}</p>}
                  {service.service_area && (
                    <div className="other-service-detail"><FiMapPin aria-hidden="true" /><span>{service.service_area}</span></div>
                  )}
                  {service.branch_name && service.branch_name !== 'All Branches' && (
                    <div className="other-service-detail"><FiBriefcase aria-hidden="true" /><span>{service.branch_name} branch</span></div>
                  )}
                  {service.contactUnlocked && service.hasContactDetails ? (
                    <div className="other-service-contact-list">
                      {service.phone && <a href={`tel:${service.phone}`}><FiPhone aria-hidden="true" />{service.phone}</a>}
                      {service.email && <a href={`mailto:${service.email}`}><FiMail aria-hidden="true" />{service.email}</a>}
                      {website && (
                        <a href={website} target="_blank" rel="noreferrer">
                          <FiExternalLink aria-hidden="true" />Visit website
                        </a>
                      )}
                    </div>
                  ) : service.hasContactDetails ? (
                    <div className="other-service-contact-locked">
                      <div className="other-service-contact-preview" aria-hidden="true">
                        {service.hasPhone && <span><FiPhone />+91 ••••• •••••</span>}
                        {service.hasEmail && <span><FiMail />provider@example.com</span>}
                        {service.hasWebsite && <span><FiExternalLink />provider website</span>}
                      </div>
                      <div className="other-service-contact-lock-message">
                        <FiLock aria-hidden="true" />
                        <span>Provider contact details are locked.</span>
                      </div>
                      {user?.role === 'customer' ? (
                        <Button
                          type="button"
                          color="primary"
                          className="other-service-unlock-button"
                          disabled={Boolean(unlockingServiceId)}
                          onClick={() => startContactUnlock(service)}
                        >
                          {unlockingServiceId === service.id
                            ? <Spinner size="sm" />
                            : <FiCreditCard aria-hidden="true" />}
                          {unlockingServiceId === service.id
                            ? 'Opening secure checkout…'
                            : `Unlock contacts · ₹${service.contactUnlockPrice || 1}`}
                        </Button>
                      ) : (
                        <span className="other-service-contact-hint">Sign in as a customer to unlock provider contacts.</span>
                      )}
                    </div>
                  ) : (
                    <div className="other-service-contact-list other-service-contact-unavailable">
                      Provider contact details have not been shared yet.
                    </div>
                  )}
                </CardBody>
              </Card>
            );
          })}
        </div>
      ) : (
        <div className="other-services-empty">
          <span className="other-services-empty-icon"><FiSearch aria-hidden="true" /></span>
          <h3>{activeCategory
            ? `No ${activeCategory.name.toLowerCase()} providers listed yet`
            : services.length ? 'No matching providers' : 'No service providers yet'}</h3>
          <p>
            {activeCategory
              ? 'Check back soon, or contact the NanoSpace team to suggest a provider for this category.'
              : services.length
              ? 'Try another service name or category.'
              : canManageServices
                ? 'Add providers to make them discoverable to your NanoSpace community.'
                : 'Check back soon as our provider directory grows.'}
          </p>
          {activeCategory && canManageServices && (
            <Button color="primary" className="btn-primary-custom" onClick={() => startCreate(activeCategory.name)}>
              <FiPlus className="me-2" />Add provider
            </Button>
          )}
          {!activeCategory && !services.length && canManageServices && (
            <Button color="primary" className="btn-primary-custom" onClick={() => startCreate()}>
              <FiPlus className="me-2" />Add the first provider
            </Button>
          )}
        </div>
      ))}

      <Modal
        isOpen={categoryModalOpen}
        toggle={() => !categorySaving && setCategoryModalOpen(false)}
        centered
        className="other-service-modal"
      >
        <ModalHeader toggle={() => !categorySaving && setCategoryModalOpen(false)}>
          Add service category
        </ModalHeader>
        <Form onSubmit={saveCategory}>
          <ModalBody>
            <FormGroup>
              <Label for="service-category-name">Category name</Label>
              <Input
                id="service-category-name"
                value={categoryForm.name}
                onChange={(event) => setCategoryForm((current) => ({ ...current, name: event.target.value }))}
                maxLength={100}
                required
              />
            </FormGroup>
            <FormGroup>
              <Label for="service-category-description">Description</Label>
              <Input
                id="service-category-description"
                type="textarea"
                rows="3"
                value={categoryForm.description}
                onChange={(event) => setCategoryForm((current) => ({ ...current, description: event.target.value }))}
                maxLength={500}
              />
            </FormGroup>
            <FormGroup className="mb-0">
              <Label for="service-category-image">Category image</Label>
              <Input
                id="service-category-image"
                type="file"
                accept="image/jpeg,image/png,image/webp"
                onChange={(event) => setCategoryImage(event.target.files?.[0] || null)}
                required
              />
              <small className="text-muted">JPG, PNG, or WebP; maximum size 5 MB.</small>
            </FormGroup>
          </ModalBody>
          <ModalFooter>
            <Button type="button" color="light" disabled={categorySaving} onClick={() => setCategoryModalOpen(false)}>Cancel</Button>
            <Button type="submit" color="primary" className="btn-primary-custom" disabled={categorySaving}>
              {categorySaving ? <Spinner size="sm" className="me-2" /> : <FiPlus className="me-2" />}
              {categorySaving ? 'Saving...' : 'Add service category'}
            </Button>
          </ModalFooter>
        </Form>
      </Modal>

      <Modal isOpen={modalOpen} toggle={() => !saving && setModalOpen(false)} centered className="other-service-modal">
        <ModalHeader toggle={() => !saving && setModalOpen(false)}>
          {editingService ? 'Edit service provider' : 'Add service provider'}
        </ModalHeader>
        <Form onSubmit={saveService}>
          <ModalBody>
            <div className="other-service-form-grid">
              <FormGroup>
                <Label for="service-name">Business / provider name</Label>
                <Input id="service-name" name="name" value={form.name} onChange={updateForm} maxLength={180} required />
              </FormGroup>
              <FormGroup>
                <Label for="service-category">Service category</Label>
                <Input
                  id="service-category"
                  name="category"
                  value={form.category}
                  onChange={updateForm}
                  placeholder="Catering, Legal, Interior Design…"
                  list="other-service-category-options"
                  maxLength={100}
                  required
                />
                <datalist id="other-service-category-options">
                  {SERVICE_CATEGORIES.map((category) => <option key={category.name} value={category.name} />)}
                </datalist>
              </FormGroup>
              <FormGroup className="other-service-form-wide">
                <Label for="service-description">Description</Label>
                <Input id="service-description" name="description" type="textarea" rows="3" value={form.description} onChange={updateForm} maxLength={10000} />
              </FormGroup>
              <FormGroup>
                <Label for="service-phone">Phone</Label>
                <Input id="service-phone" name="phone" type="tel" value={form.phone} onChange={updateForm} maxLength={40} />
              </FormGroup>
              <FormGroup>
                <Label for="service-email">Email</Label>
                <Input id="service-email" name="email" type="email" value={form.email} onChange={updateForm} maxLength={255} />
              </FormGroup>
              <FormGroup>
                <Label for="service-website">Website</Label>
                <Input id="service-website" name="website" type="text" value={form.website} onChange={updateForm} placeholder="https://example.com" maxLength={500} />
              </FormGroup>
              <FormGroup>
                <Label for="service-area">Service area</Label>
                <Input id="service-area" name="serviceArea" value={form.serviceArea} onChange={updateForm} placeholder="Hyderabad, Telangana" maxLength={180} />
              </FormGroup>
              {user?.role === 'super_admin' && (
                <FormGroup>
                <Label for="service-branch">Visibility</Label>
                <Input id="service-branch" name="branchId" type="select" value={form.branchId} onChange={updateForm}>
                  <option value="">All branches</option>
                  {branches.map((branch) => <option value={branch.id} key={branch.id}>{branch.name}</option>)}
                </Input>
                </FormGroup>
              )}
            {user?.role === 'branch_admin' && (
                <p className="other-service-branch-note other-service-form-wide">This provider will be visible to users assigned to {user.branch || 'your branch'}.</p>
            )}
            </div>
          </ModalBody>
          <ModalFooter>
            <Button color="light" type="button" disabled={saving} onClick={() => setModalOpen(false)}>Cancel</Button>
            <Button color="primary" className="btn-primary-custom" type="submit" disabled={saving}>
              {saving ? <Spinner size="sm" className="me-2" /> : null}
              {editingService ? 'Save changes' : 'Add provider'}
            </Button>
          </ModalFooter>
        </Form>
      </Modal>

      <Modal isOpen={Boolean(serviceToRemove)} toggle={() => !saving && setServiceToRemove(null)} centered size="sm">
        <ModalHeader toggle={() => !saving && setServiceToRemove(null)}>Remove provider</ModalHeader>
        <ModalBody>
          Remove <strong>{serviceToRemove?.name}</strong> from the active directory? It can be restored by an administrator.
        </ModalBody>
        <ModalFooter>
          <Button color="light" disabled={saving} onClick={() => setServiceToRemove(null)}>Cancel</Button>
          <Button color="danger" disabled={saving} onClick={removeService}>
            {saving ? <Spinner size="sm" className="me-2" /> : <FiTrash2 className="me-2" />}
            Remove
          </Button>
        </ModalFooter>
      </Modal>
    </section>
  );
}
