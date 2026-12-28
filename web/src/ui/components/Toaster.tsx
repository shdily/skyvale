import { createPortal } from 'react-dom';
import { useToasts } from '@/app/toast';
import { Icon } from './Icon';

export function Toaster() {
  const items = useToasts((state) => state.items);
  const outlet = useToasts((state) => state.outlet);

  return createPortal(
    <div className="toast-stack" role="status" aria-live="polite">
      {items.map((item) => (
        <div className="toast" data-tone={item.tone} key={item.id}>
          <span className="toast__icon">
            <Icon name={item.tone === 'warning' ? 'alert' : item.tone === 'success' ? 'check' : 'info'} size={15} />
          </span>
          <span className="toast__text">{item.text}</span>
        </div>
      ))}
    </div>,
    outlet ?? document.body,
  );
}
