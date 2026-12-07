import { useEffect, useMemo, useState } from 'react';
import { useDispatch, useSelector } from 'react-redux';
import { Alert, Badge, Button, Card, Form, FormGroup, Input, Label, Modal, ModalBody, ModalHeader, Spinner } from 'reactstrap';
import { FiCheckCircle, FiEdit2, FiFileText, FiPlus, FiSearch } from 'react-icons/fi';
import DataTable from '../shared/DataTable';
import { addInventoryItem, hydrateInventory, updateInventoryItem } from '../../store/slices/inventorySlice';
import { showSuccess, showError } from '../../utils/toast';
import { api, getApiCollection, getApiErrorMessage, isApiEnabled, normalizeInventoryItem } from '../../services/api';
import useDataChangeVersion from '../../hooks/useDataChangeVersion';

const emptyItem = { name: '', description: '', rate: '', unit: 'month', type: 'Service', status: 'Active' };
const money = (rate) => new Intl.NumberFormat('en-IN', {
  style: 'currency',
  currency: 'INR',
  maximumFractionDigits: 2,
}).format(Number(rate) || 0);

const normalizeInventoryCollection = (response) => {
  const records = getApiCollection(response);
  const normalized = records.map(normalizeInventoryItem);
  const items = normalized.filter(Boolean);
  return {
    items,
    skipped: normalized.length - items.length,
  };
};

export default function InventoryManagement({ user }) {
  const dataChangeVersion = useDataChangeVersion();
  const dispatch = useDispatch();
  const items = useSelector((state) => state.inventory);
  const canManage = user.role === 'super_admin';
  const [branches, setBranches] = useState([]);
  const [selectedBranchId, setSelectedBranchId] = useState(user.branchId || user.branch_id || '');
  const [query, setQuery] = useState('');
  const [modalOpen, setModalOpen] = useState(false);
  const [editingId, setEditingId] = useState(null);
  const [form, setForm] = useState(emptyItem);
  const [notice, setNotice] = useState('');
  const [loading, setLoading] = useState(isApiEnabled);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!isApiEnabled) return undefined;
    let active = true;
    api.branches.list()
      .then((result) => {
        if (!active) return;
        const branchRows = getApiCollection(result);
        const availableBranches = canManage
          ? branchRows
          : branchRows.filter((branch) =>
            String(branch.id) === String(user.branchId || user.branch_id) ||
            String(branch.name || '').toLowerCase() === String(user.branch || '').toLowerCase()
          );
        setBranches(availableBranches);
        setSelectedBranchId((current) => {
          if (availableBranches.some((branch) => String(branch.id) === String(current))) return current;
          const userBranch = availableBranches.find((branch) =>
            String(branch.name || '').toLowerCase() === String(user.branch || '').toLowerCase()
          );
          return String(userBranch?.id || availableBranches[0]?.id || '');
        });
      })
      .catch((error) => {
        console.error('Could not load inventory branches:', error);
        if (active) {
          setNotice(getApiErrorMessage(error, 'Inventory branches could not be loaded.'));
          setLoading(false);
        }
      });
    return () => { active = false; };
  }, [canManage, user.branch, user.branchId, user.branch_id]);

  useEffect(() => {
    if (!isApiEnabled) return undefined;
    if (isApiEnabled && !selectedBranchId) {
      dispatch(hydrateInventory([]));
      let active = true;
      Promise.resolve().then(() => {
        if (active) setLoading(false);
      });
      return () => { active = false; };
    }
    let active = true;
    Promise.resolve().then(() => {
      if (active) setLoading(true);
    });
    dispatch(hydrateInventory([]));
    api.inventory.list({ branchId: selectedBranchId })
      .then((result) => {
        const { items: normalizedItems, skipped } = normalizeInventoryCollection(result);
        if (active) {
          dispatch(hydrateInventory(normalizedItems));
          setNotice(skipped ? `${skipped} inventory record${skipped === 1 ? ' was' : 's were'} skipped because the API record is missing an ID, price, or billing unit.` : '');
        }
      })
      .catch((error) => {
        console.error('Could not load inventory from API:', error);
        if (active) setNotice(getApiErrorMessage(error, 'Inventory could not be loaded from the API.'));
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => { active = false; };
  }, [dataChangeVersion, dispatch, selectedBranchId]);

  const filteredItems = useMemo(() => items.filter((item) =>
    `${item.name} ${item.description} ${item.id} ${item.unit}`.toLowerCase().includes(query.toLowerCase())
  ), [items, query]);

  const openAddModal = () => {
    if (!selectedBranchId) {
      setNotice('Select a branch before adding inventory.');
      return;
    }
    setEditingId(null);
    setForm(emptyItem);
    setModalOpen(true);
  };

  const openEditModal = (item) => {
    setEditingId(item.id);
    setForm({ ...item, rate: String(item.rate) });
    setModalOpen(true);
  };

  const saveItem = async (event) => {
    event.preventDefault();
    const rate = Number(form.rate);
    if (!form.name.trim() || !Number.isFinite(rate) || rate < 0) {
      setNotice('Enter an item name and a valid price of zero or more.');
      return;
    }

    const item = {
      ...form,
      branchId: selectedBranchId,
      productType: form.type,
      isActive: form.status === 'Active',
      ...(editingId ? { id: editingId } : {}),
      name: form.name.trim(),
      rate,
    };
    if (isApiEnabled) {
      setBusy(true);
      try {
        if (editingId) await api.inventory.update(editingId, item);
        else await api.inventory.create(item);
        const refreshed = await api.inventory.list({ branchId: selectedBranchId });
        const { items: normalizedItems, skipped } = normalizeInventoryCollection(refreshed);
        dispatch(hydrateInventory(normalizedItems));
        setNotice(skipped
          ? `${editingId ? 'Inventory item updated' : 'Inventory item added'}, but ${skipped} invalid API record${skipped === 1 ? ' was' : 's were'} skipped.`
          : editingId ? 'Inventory item updated.' : 'Inventory item added.');
        setModalOpen(false);
      } catch (error) {
        console.error('Could not save inventory item:', error);
        const _invErr = getApiErrorMessage(error, 'Inventory item could not be saved.'); setNotice(_invErr); showError(_invErr);
      } finally {
        setBusy(false);
      }
      return;
    }

    if (editingId) dispatch(updateInventoryItem(item));
    else dispatch(addInventoryItem({ ...item, id: `INV-${Date.now()}` }));
    const _invMsg = editingId ? 'Inventory item updated.' : 'Inventory item added.'; setNotice(_invMsg); showSuccess(_invMsg);
    setModalOpen(false);
  };

  const columns = [
    {
      key: 'name',
      label: 'Item',
      render: (_, item) => (
        <>
          <strong>{item.name}</strong>
          <small className="inventory-item-id d-block">{item.id}</small>
        </>
      ),
    },
    {
      key: 'description',
      label: 'Description',
      render: (v) => <span className="inventory-description">{v}</span>,
    },
    {
      key: 'rate',
      label: 'Price',
      render: (v) => <span className="text-nowrap fw-semibold">{money(v)}</span>,
    },
    { key: 'unit', label: 'Unit' },
    { key: 'type', label: 'Type' },
    {
      key: 'status',
      label: 'Status',
      render: (v) => <Badge color={v === 'Active' ? 'success' : 'secondary'} pill>{v}</Badge>,
    },
    ...(canManage ? [{
      key: 'actions',
      label: 'Actions',
      render: (_, item) => (
        <Button color="light" size="sm" className="inventory-edit-button" onClick={() => openEditModal(item)} aria-label={`Edit ${item.name}`}>
          <FiEdit2 className="me-1" />Edit
        </Button>
      ),
    }] : []),
  ];

  return (
    <div className="inventory-management">
      <div className="page-heading-row">
        <div>
          <div className="eyebrow">NANOSPACE / WORKSPACE</div>
          <h2>Inventory</h2>
        <p>{canManage ? 'Manage inventory and pricing separately for each branch.' : 'View inventory and pricing configured for your branch.'}</p>
        </div>
      <div className="heading-actions inventory-heading-actions">
        {canManage && (
          <Input
            type="select"
            value={selectedBranchId}
            onChange={(event) => setSelectedBranchId(event.target.value)}
            disabled={modalOpen || busy}
            aria-label="Select inventory branch"
            style={{ maxWidth: 240 }}
          >
            <option value="">Select branch</option>
            {branches.map((branch) => <option key={branch.id} value={branch.id}>{branch.name}</option>)}
          </Input>
        )}
        {canManage && <Button color="primary" className="btn-primary-custom inventory-add-button" onClick={openAddModal} disabled={!selectedBranchId}>
          <FiPlus className="me-2" />Add inventory item
        </Button>}
      </div>
      </div>

      {notice && <Alert color={notice.toLowerCase().includes('could not') ? 'danger' : notice.toLowerCase().includes('skipped') ? 'warning' : 'success'} toggle={() => setNotice('')}>{notice}</Alert>}

      <Card className="panel-card border-0">
        <div className="panel-toolbar inventory-toolbar">
          <div>
            <h3>Inventory catalogue</h3>
            <p>{items.length} items{branches.find((branch) => String(branch.id) === String(selectedBranchId)) ? ` · ${branches.find((branch) => String(branch.id) === String(selectedBranchId)).name}` : ''}</p>
          </div>
          <div className="table-search">
            <FiSearch size={16} />
            <Input
              value={query}
              onChange={(event) => setQuery(event.target.value)}
              placeholder="Search inventory..."
              bsSize="sm"
              aria-label="Search inventory"
            />
          </div>
        </div>
        {loading ? (
          <div className="text-center py-4"><Spinner size="sm" className="me-2" />Loading inventory...</div>
        ) : (
          <DataTable
            columns={columns}
            rows={filteredItems}
            rowKey="id"
            pageSize={10}
            emptyMessage="No inventory items match your search."
            itemLabel="items"
            searchable={false}
          />
        )}
      </Card>

      {canManage && <Modal isOpen={modalOpen} toggle={() => setModalOpen(false)} centered size="lg" className="inventory-create-modal">
        <ModalHeader toggle={() => setModalOpen(false)} className="record-create-modal-header">
          <div className="user-account-modal-title">
            <span className="customer-create-title-icon"><FiFileText /></span>
            <div>
              <div className="customer-create-title-line">
                <span>{editingId ? 'Edit inventory item' : 'Add inventory item'}</span>
                {!editingId && <span className="customer-create-new-badge">NEW</span>}
              </div>
              <small>
                Manage this item and its price for {branches.find((branch) => String(branch.id) === String(selectedBranchId))?.name || 'the selected branch'}.
              </small>
            </div>
          </div>
        </ModalHeader>
        <ModalBody>
          <Form onSubmit={saveItem} className="record-create-form inventory-compact-form">
            <div className="customer-create-card-heading record-create-form-heading">
              <div className="customer-create-section-icon"><FiFileText /></div>
              <div>
                <h2>Inventory Item Information</h2>
                <p>Item description, pricing and availability</p>
              </div>
              <span className="customer-create-section-tag">INVENTORY</span>
            </div>
            <FormGroup>
              <Label for="inventory-name">Item name</Label>
              <Input id="inventory-name" required maxLength="100" value={form.name} onChange={(event) => setForm({ ...form, name: event.target.value })} placeholder="e.g. Meeting room" />
            </FormGroup>
            <FormGroup>
              <Label for="inventory-description">Description</Label>
              <Input id="inventory-description" value={form.description} onChange={(event) => setForm({ ...form, description: event.target.value })} placeholder="Describe this workspace or service" />
            </FormGroup>
            <FormGroup>
              <Label for="inventory-rate">Price (₹)</Label>
              <Input id="inventory-rate" type="number" min="0" step="0.01" required value={form.rate} onChange={(event) => setForm({ ...form, rate: event.target.value })} />
            </FormGroup>
            <FormGroup>
              <Label for="inventory-unit">Billing unit</Label>
              <Input id="inventory-unit" required maxLength="30" value={form.unit} onChange={(event) => setForm({ ...form, unit: event.target.value })} placeholder="day, month, session..." />
            </FormGroup>
            <FormGroup>
              <Label for="inventory-type">Type</Label>
              <Input id="inventory-type" value={form.type} onChange={(event) => setForm({ ...form, type: event.target.value })} />
            </FormGroup>
            <FormGroup>
              <Label for="inventory-status">Status</Label>
              <Input id="inventory-status" type="select" value={form.status} onChange={(event) => setForm({ ...form, status: event.target.value })}>
                <option>Active</option>
                <option>Inactive</option>
              </Input>
            </FormGroup>
            <footer className="customer-create-footer record-create-form-footer">
              <span>Review the item details before saving.</span>
              <div>
                <Button type="button" className="customer-create-cancel" onClick={() => setModalOpen(false)}>Cancel</Button>
                <Button type="submit" className="customer-create-save" disabled={busy}>
                  {busy ? <Spinner size="sm" /> : <FiCheckCircle />}
                  {busy ? 'Saving...' : editingId ? 'Save Changes' : 'Add Item'}
                </Button>
              </div>
            </footer>
          </Form>
        </ModalBody>
      </Modal>}
    </div>
  );
}
