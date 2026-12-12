import { Input, Label, TextField } from 'heroui-native';

/** A labelled text input (HeroUI TextField) with the app's defaults. */
export function FormField({
  label,
  value,
  onChange,
  maxLength = 200,
  keyboardType = 'default',
  disabled = false,
  multiline = false,
  placeholder,
  testID,
}: {
  label: string;
  value: string;
  onChange: (value: string) => void;
  maxLength?: number;
  keyboardType?: 'default' | 'phone-pad' | 'decimal-pad' | 'number-pad' | 'email-address';
  disabled?: boolean;
  multiline?: boolean;
  placeholder?: string;
  testID?: string;
}) {
  return (
    <TextField isDisabled={disabled}>
      <Label>{label}</Label>
      <Input
        testID={testID}
        value={value}
        editable={!disabled}
        maxLength={maxLength}
        keyboardType={keyboardType}
        autoCapitalize={keyboardType === 'email-address' ? 'none' : 'sentences'}
        multiline={multiline}
        placeholder={placeholder}
        onChangeText={onChange}
      />
    </TextField>
  );
}
