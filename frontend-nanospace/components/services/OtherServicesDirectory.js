import { useEffect, useMemo, useState } from 'react';
import { useRouter } from 'next/router';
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
  FiBookOpen,
  FiBriefcase,
  FiCoffee,
  FiCreditCard,
  FiDollarSign,
  FiEdit2,
  FiExternalLink,
  FiArrowLeft,
  FiHome,
  FiMail,
  FiLock,
  FiMapPin,
  FiMonitor,
  FiPhone,
  FiPlus,
  FiPrinter,
  FiSearch,
  FiShield,
  FiTrash2,
  FiTruck,
  FiTool,
} from 'react-icons/fi';
import { api, getApiCollection, getApiErrorMessage, getApiPayload, isApiEnabled } from '../../services/api';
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
    icon: FiBookOpen,
  },
  {
    name: 'Interior Design',
    description: 'Office space planning, interior design, fit-outs and renovation.',
    examples: 'Office interiors · Space planning · Fit-outs',
    icon: FiHome,
  },
  {
    name: 'IT & Networking',
    description: 'IT support, network setup, device servicing and security solutions.',
    examples: 'IT support · Wi-Fi setup · Device repair',
    icon: FiMonitor,
  },
  {
    name: 'Catering & Pantry',
    description: 'Office meals, event catering, pantry supplies and refreshments.',
    examples: 'Office meals · Event catering · Pantry supplies',
    icon: FiCoffee,
  },
  {
    name: 'Furniture & Office Supplies',
    description: 'Office furniture, ergonomic seating, equipment and everyday supplies.',
    examples: 'Desks & chairs · Office equipment · Supplies',
    icon: FiTool,
  },
  {
    name: 'Accounting & Tax',
    description: 'Bookkeeping, accounting, GST filing and tax advisory services.',
    examples: 'Bookkeeping · GST filing · Tax advisory',
    icon: FiDollarSign,
  },
  {
    name: 'Branding & Printing',
    description: 'Graphic design, business stationery, signage and print services.',
    examples: 'Graphic design · Signage · Printing',
    icon: FiPrinter,
  },
  {
    name: 'Cleaning & Facility Management',
    description: 'Office cleaning, maintenance, pest control and facility support.',
    examples: 'Office cleaning · Maintenance · Pest control',
    icon: FiShield,
  },
  {
    name: 'Moving & Relocation',
    description: 'Office shifting, packing, local transport and relocation support.',
    examples: 'Office shifting · Packing · Transport',
    icon: FiTruck,
  },
  {
    name: 'Business Services',
    description: 'Recruitment, consulting, event support and other business services.',
    examples: 'Recruitment · Consulting · Event support',
    icon: FiBriefcase,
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
  const [selectedCategory, setSelectedCategory] = useState('All services');
  const [includeInactive, setIncludeInactive] = useState(false);
  const [loading, setLoading] = useState(isApiEnabled);
  const [error, setError] = useState('');
  const [branchError, setBranchError] = useState('');
  const [unlockingServiceId, setUnlockingServiceId] = useState('');
  const [saving, setSaving] = useState(false);
  const [modalOpen, setModalOpen] = useState(false);
  const [editingService, setEditingService] = useState(null);
  const [serviceToRemove, setServiceToRemove] = useState(null);
  const [form, setForm] = useState(EMPTY_FORM);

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

  const categories = useMemo(() => (
    ['All services', ...new Set(services.map((service) => String(service.category || '').trim()).filter(Boolean))]
  ), [services]);
  const serviceCategoryCards = useMemo(() => {
    const knownCategories = new Set(SERVICE_CATEGORIES.map((category) => category.name.toLowerCase()));
    const customCategories = [...new Set(services
      .map((service) => String(service.category || '').trim())
      .filter((category) => category && !knownCategories.has(category.toLowerCase())))]
      .map((name) => ({
        name,
        description: `Browse ${name.toLowerCase()} providers and services available to the NanoSpace community.`,
        examples: 'Local providers · Business support · Professional services',
        icon: FiBriefcase,
      }));
    return [...SERVICE_CATEGORIES, ...customCategories].map((category) => ({
      ...category,
      providerCount: services.filter((service) =>
        String(service.category || '').toLowerCase() === category.name.toLowerCase()
      ).length,
    }));
  }, [services]);
  const activeCategory = useMemo(
    () => serviceCategoryCards.find((category) => categorySlug(category.name) === routeCategorySlug) || null,
    [routeCategorySlug, serviceCategoryCards],
  );

  const visibleServices = useMemo(() => {
    const normalizedQuery = query.trim().toLowerCase();
    return services.filter((service) => {
      const activeCategoryName = activeCategory?.name || selectedCategory;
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
  }, [activeCategory, query, selectedCategory, services]);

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

  if (!isApiEnabled) {
    return (
      <Alert color="warning">
        The service directory requires the API-backed application mode. Switch the app to API mode to browse or manage providers.
      </Alert>
    );
  }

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
          <Button type="button" color="light" onClick={() => router.push('/other-services')}>
            <FiArrowLeft className="me-2" />All service categories
          </Button>
        ) : canManageServices ? (
          <div className="other-services-admin-actions">
            <Button
              color="light"
              onClick={() => setIncludeInactive((current) => !current)}
              aria-pressed={includeInactive}
            >
              {includeInactive ? 'Hide inactive' : 'Show inactive'}
            </Button>
            <Button color="primary" className="btn-primary-custom" onClick={startCreate}>
              <FiPlus className="me-2" />Add provider
            </Button>
          </div>
        ) : null}
      </div>

      <div className="other-services-search-panel">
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
        {!routeCategorySlug && <div className="other-services-category-list" aria-label="Filter by service category">
          {categories.map((category) => (
            <Button
              key={category}
              size="sm"
              color={selectedCategory === category ? 'primary' : 'light'}
              className={selectedCategory === category ? 'active' : ''}
              aria-pressed={selectedCategory === category}
              onClick={() => setSelectedCategory(category)}
            >
              {category}
            </Button>
          ))}
        </div>}
      </div>

      {!routeCategorySlug && <section className="other-service-categories" aria-labelledby="other-service-categories-heading">
        <div className="other-service-categories-heading">
          <div>
            <h3 id="other-service-categories-heading">Browse service categories</h3>
            <p>Explore the types of local professionals and business services you can find.</p>
          </div>
          {selectedCategory !== 'All services' && (
            <Button type="button" color="light" size="sm" onClick={() => setSelectedCategory('All services')}>
              Show all providers
            </Button>
          )}
        </div>
        <div className="other-service-category-grid">
          {serviceCategoryCards.map((category) => {
            const CategoryIcon = category.icon;
            const isSelected = selectedCategory.toLowerCase() === category.name.toLowerCase();
            return (
              <Card className={`other-service-category-card ${isSelected ? 'is-selected' : ''}`} key={category.name}>
                <CardBody>
                  <button
                    type="button"
                    className="other-service-category-select"
                    aria-label={`View ${category.name} providers`}
                    onClick={() => {
                      router.push(`/other-services/${categorySlug(category.name)}`);
                    }}
                  >
                    <span className="other-service-category-icon"><CategoryIcon aria-hidden="true" /></span>
                    <span className="other-service-category-name">{category.name}</span>
                    <span className="other-service-category-description">{category.description}</span>
                    <span className="other-service-category-examples">{category.examples}</span>
                    <span className={`other-service-category-count ${category.providerCount ? 'has-providers' : ''}`}>
                      {category.providerCount
                        ? `${category.providerCount} ${category.providerCount === 1 ? 'provider' : 'providers'} listed`
                        : 'Providers coming soon'}
                    </span>
                  </button>
                  {canManageServices && (
                    <Button
                      type="button"
                      color="light"
                      size="sm"
                      className="other-service-category-add"
                      onClick={() => startCreate(category.name)}
                    >
                      <FiPlus aria-hidden="true" /> Add provider
                    </Button>
                  )}
                </CardBody>
              </Card>
            );
          })}
        </div>
      </section>}

      {error && <Alert color="danger">{error}</Alert>}
      {branchError && <Alert color="warning">{branchError}</Alert>}
      {loading ? (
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
      )}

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
