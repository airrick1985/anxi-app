// 本功能的提示：放在下方並縮短時間，不蓋住標題列與對話的返回、已處理按鈕
import { useToast as useBaseToast } from 'vue-toastification';
import './careToast.css';

const options = timeout => ({ position: 'bottom-center', timeout, toastClassName: 'care-toast', hideProgressBar: true, closeButton: false, icon: false });
export function useToast() {
  const toast = useBaseToast();
  return {
    success: message => toast.success(message, options(1800)),
    warning: message => toast.warning(message, options(4500)),
    error: message => toast.error(message, options(5000)),
  };
}
